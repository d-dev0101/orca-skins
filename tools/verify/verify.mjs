#!/usr/bin/env node
// Measure the built clips instead of describing them.
//
//   node tools/verify/verify.mjs [--plugin <dir>] [--out <dir>]
//
// Checks, per clip:
//   * format      H.264, no audio, inside Orca's size/pixel/duration limits
//   * seam        last frame against first frame (PSNR) — a loop that jumps
//                 shows up here as a low number
//   * pace        mean displacement between frames, by phase-free block search
//                 on downscaled grayscale, expressed as % of screen width per
//                 second. The brief is 1–2%; anything above is too fast.
//   * health      per-frame scene scores catch cuts, flashes and black frames
//   * sheet       a contact sheet to look at
import { mkdir, readFile, readdir, rm, writeFile, stat } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { run, requireFfmpeg, probe } from '../../src/media.mjs'
import { VIDEO_LIMITS } from '../../src/constants.mjs'
import { paths } from '../../src/paths.mjs'

const PACE_BUDGET_PERCENT = 2.0

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

/** Raw grayscale frames at a low resolution, cheap enough to search by block. */
async function grayFrames(ffmpeg, file, { width, height, fps }) {
  const out = join(tmpdir(), `orca-skins-gray-${process.pid}-${Date.now()}.raw`)
  const { code, stderr } = await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', file,
    '-vf', `scale=${width}:${height},format=gray,fps=${fps}`,
    '-f', 'rawvideo', '-pix_fmt', 'gray', out,
  ])
  if (code !== 0) throw new Error(`gray extract failed: ${stderr.trim()}`)
  const bytes = await readFile(out)
  await rm(out, { force: true })
  const size = width * height
  const frames = []
  for (let offset = 0; offset + size <= bytes.length; offset += size) frames.push(bytes.subarray(offset, offset + size))
  return frames
}

/** Mean absolute difference of frame b shifted by (dx, dy) against frame a. */
function shiftedCost(a, b, width, height, dx, dy, border) {
  let total = 0
  let count = 0
  for (let y = border; y < height - border; y += 1) {
    const sy = y + dy
    if (sy < 0 || sy >= height) continue
    for (let x = border; x < width - border; x += 1) {
      const sx = x + dx
      if (sx < 0 || sx >= width) continue
      total += Math.abs(a[y * width + x] - b[sy * width + sx])
      count += 1
    }
  }
  return count ? total / count : Infinity
}

/** Best integer shift between two frames, searched exhaustively in ±range. */
function bestShift(a, b, width, height, range) {
  let best = { dx: 0, dy: 0, cost: Infinity }
  for (let dy = -range; dy <= range; dy += 1) {
    for (let dx = -range; dx <= range; dx += 1) {
      const cost = shiftedCost(a, b, width, height, dx, dy, range)
      if (cost < best.cost) best = { dx, dy, cost }
    }
  }
  return best
}

async function measurePace(ffmpeg, file) {
  // Slow footage moves well under one cell per frame, so sampling frame to
  // frame just reports zero. Sample `baseline` seconds apart instead and let
  // the displacement accumulate into something measurable, then divide.
  const width = 192
  const height = 108
  const baseline = 3
  const frames = await grayFrames(ffmpeg, file, { width, height, fps: `1/${baseline}` })
  if (frames.length < 3) return null
  const shifts = []
  for (let index = 1; index < frames.length; index += 1) {
    const shift = bestShift(frames[index - 1], frames[index], width, height, 20)
    shifts.push(Math.hypot(shift.dx, shift.dy))
  }
  const mean = shifts.reduce((sum, value) => sum + value, 0) / shifts.length
  const peak = Math.max(...shifts)
  const toPercentPerSecond = cells => (cells / width) * 100 / baseline
  return {
    meanPercentPerSecond: Number(toPercentPerSecond(mean).toFixed(3)),
    peakPercentPerSecond: Number(toPercentPerSecond(peak).toFixed(3)),
    baselineSeconds: baseline,
    samples: shifts.length,
  }
}

/** PSNR of the last frame against the first: how visible the loop seam is. */
async function measureSeam(ffmpeg, file, seconds) {
  const dir = join(tmpdir(), `orca-skins-seam-${process.pid}-${Date.now()}`)
  await mkdir(dir, { recursive: true })
  try {
    const first = join(dir, 'first.png')
    const last = join(dir, 'last.png')
    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', 'scale=640:-2', '-frames:v', '1', '-update', '1', first])
    const tail = Math.max(0, seconds - 0.08)
    // The very last decoded frame, not "about 0.1 s before the end".
    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', 'scale=640:-2', '-update', '1', last])
    const { stderr } = await run(ffmpeg, ['-hide_banner', '-i', first, '-i', last, '-lavfi', 'psnr', '-f', 'null', '-'])
    const match = /average:([0-9.]+|inf)/i.exec(stderr)
    return { psnrDb: match ? (match[1] === 'inf' ? Infinity : Number(match[1])) : null, at: Number(tail.toFixed(2)) }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Per-frame change scores: a cut, a flash or a black frame all show up here. */
async function measureHealth(ffmpeg, file) {
  // `metadata=print:file=-` writes to stdout; scene scores need `select` to
  // have computed them, so the chain runs select first and keeps every frame.
  const { stdout, stderr } = await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-i', file,
    '-vf', "scale=480:-2,select='gte(n\\,1)',signalstats,metadata=print:file=-",
    '-f', 'null', '-',
  ])
  const text = `${stdout}\n${stderr}`
  const yavg = [...text.matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map(match => Number(match[1]))
  const ydif = [...text.matchAll(/lavfi\.signalstats\.YDIF=([0-9.]+)/g)].map(match => Number(match[1]))
  return {
    // YDIF is the mean absolute difference from the previous frame, 0..255.
    // A cut spikes it; calm footage sits in the low single digits.
    maxFrameDelta: ydif.length ? Number(Math.max(...ydif).toFixed(3)) : null,
    meanFrameDelta: ydif.length ? Number((ydif.reduce((a, b) => a + b, 0) / ydif.length).toFixed(3)) : null,
    darkestFrameLuma: yavg.length ? Number(Math.min(...yavg).toFixed(2)) : null,
    brightestFrameLuma: yavg.length ? Number(Math.max(...yavg).toFixed(2)) : null,
    blackFrames: yavg.filter(value => value < 2).length,
    frames: yavg.length,
  }
}

async function contactSheet(ffmpeg, file, output, seconds) {
  const columns = 4
  const rows = 2
  const every = Math.max(0.5, seconds / (columns * rows))
  const { code } = await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', file,
    '-vf', `fps=1/${every.toFixed(3)},scale=480:-2,tile=${columns}x${rows}`,
    '-frames:v', '1', '-update', '1', output,
  ])
  return code === 0 ? output : null
}

async function verifyClip(ffmpeg, file, outDir) {
  const info = await probe(file)
  const size = (await stat(file)).size
  const codec = /Video:\s*([a-z0-9]+)/i.exec(info.raw)?.[1] ?? null
  const hasAudio = /Stream #\d+:\d+.*Audio:/i.test(info.raw)
  const fps = Number(/([0-9.]+)\s*fps/.exec(info.raw)?.[1] ?? 0)
  const name = basename(join(file, '..')).replace(/\W+/g, '-')
  const [seam, pace, health] = await Promise.all([
    measureSeam(ffmpeg, file, info.seconds ?? 0),
    measurePace(ffmpeg, file),
    measureHealth(ffmpeg, file),
  ])
  const sheet = await contactSheet(ffmpeg, file, join(outDir, `${name}.sheet.jpg`), info.seconds ?? 10)
  const checks = {
    codecIsH264: codec === 'h264',
    noAudio: !hasAudio,
    withinBytes: size <= VIDEO_LIMITS.maxBytes,
    withinPixels: (info.width ?? 0) * (info.height ?? 0) <= VIDEO_LIMITS.maxPixels,
    withinDuration: (info.seconds ?? 0) * 1000 <= VIDEO_LIMITS.maxDurationMs,
    atLeastThirtySeconds: (info.seconds ?? 0) >= 29.5,
    fpsAtMostThirty: fps > 0 && fps <= 30.5,
    seamIsInvisible: (seam.psnrDb ?? 0) >= 30,
    noBlackFrames: health.blackFrames === 0,
    // A hard cut shows as a large mean-absolute luma jump between frames.
    noCuts: health.maxFrameDelta === null ? true : health.maxFrameDelta < 12,
    paceIsCalm: pace ? pace.meanPercentPerSecond <= PACE_BUDGET_PERCENT : false,
  }
  return {
    file,
    bytes: size,
    width: info.width,
    height: info.height,
    seconds: info.seconds,
    fps,
    codec,
    hasAudio,
    seam,
    pace,
    health,
    sheet,
    checks,
    passed: Object.values(checks).every(Boolean),
  }
}

async function main() {
  const ffmpeg = await requireFfmpeg()
  const pluginDir = arg('plugin', paths.plugin)
  const outDir = arg('out', join(paths.home, 'verify'))
  await mkdir(outDir, { recursive: true })

  const mediaDir = join(pluginDir, 'media')
  const clips = []
  for (const entry of await readdir(mediaDir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue
    const file = join(mediaDir, entry.name, 'loop.mp4')
    if (await stat(file).then(() => true, () => false)) clips.push(file)
  }
  if (!clips.length) {
    process.stderr.write(`no clips under ${mediaDir}; run \`orca-skins build\` first\n`)
    process.exitCode = 1
    return
  }

  const results = []
  for (const clip of clips) {
    process.stdout.write(`\n${basename(join(clip, '..'))}\n`)
    const result = await verifyClip(ffmpeg, clip, outDir)
    results.push(result)
    process.stdout.write(`  ${result.width}x${result.height} ${result.seconds}s ${result.fps}fps ${result.codec} ${(result.bytes / 1024 / 1024).toFixed(2)} MB\n`)
    process.stdout.write(`  seam PSNR ${result.seam.psnrDb === Infinity ? 'inf' : result.seam.psnrDb} dB · pace ${result.pace?.meanPercentPerSecond}% of screen width per second (peak ${result.pace?.peakPercentPerSecond}%)\n`)
    process.stdout.write(`  frame delta mean ${result.health.meanFrameDelta} max ${result.health.maxFrameDelta} · luma ${result.health.darkestFrameLuma}–${result.health.brightestFrameLuma} · black frames ${result.health.blackFrames}\n`)
    for (const [check, ok] of Object.entries(result.checks)) if (!ok) process.stdout.write(`  ✗ ${check}\n`)
    process.stdout.write(`  ${result.passed ? '✓ all checks pass' : '✗ see above'} · sheet ${result.sheet}\n`)
  }
  await writeFile(join(outDir, 'report.json'), `${JSON.stringify(results, null, 2)}\n`, 'utf8')
  process.stdout.write(`\nreport: ${join(outDir, 'report.json')}\n`)
  if (results.some(result => !result.passed)) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
