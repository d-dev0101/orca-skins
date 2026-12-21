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
import { measureMotion } from './pace.mjs'

// Percent of frame width per second. The metric behind it is calibrated by
// `tools/verify/calibrate.mjs` against clips with known motion; run that first
// if a number here looks wrong, and never "fix" a wallpaper to satisfy a
// measurement that has not been checked.
const PACE_BUDGET_PERCENT = 2.0

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

/**
 * How visible the loop seam is.
 *
 * An absolute PSNR is the wrong test: a glittering ocean differs by ~32 dB
 * between *adjacent* frames, so 30 dB there is perfect and 40 dB is
 * impossible, while a still gradient sits at 46 dB and 40 would be a jump.
 * What matters is whether the wrap looks like one more ordinary frame step,
 * so the seam is compared against the clip's own frame-to-frame baseline.
 */
async function measureSeam(ffmpeg, file, seconds) {
  const dir = join(tmpdir(), `orca-skins-seam-${process.pid}-${Date.now()}`)
  await mkdir(dir, { recursive: true })
  try {
    const grab = async (name, args) => {
      const file_ = join(dir, name)
      const { code } = await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, '-vf', 'scale=480:-2', '-update', '1', file_])
      return code === 0 ? file_ : null
    }
    // Mean absolute difference of two frames, 0..255.
    const delta = async (a, b) => {
      const { stdout, stderr } = await run(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-i', a, '-i', b,
        '-lavfi', 'blend=all_mode=difference,signalstats,metadata=print:file=-', '-f', 'null', '-',
      ])
      const match = /lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(`${stdout}\n${stderr}`)
      return match ? Number(match[1]) : null
    }

    const first = await grab('first.png', ['-i', file, '-frames:v', '1'])
    const last = await grab('last.png', ['-i', file])
    if (!first || !last) return { psnrDb: null, wrapDelta: null, baselineDelta: null, ratio: null }

    const { stderr } = await run(ffmpeg, ['-hide_banner', '-i', first, '-i', last, '-lavfi', 'psnr', '-f', 'null', '-'])
    const match = /average:([0-9.]+|inf)/i.exec(stderr)
    const psnrDb = match ? (match[1] === 'inf' ? Infinity : Number(match[1])) : null

    const wrapDelta = await delta(first, last)

    // The clip's own ordinary step, sampled across its length.
    const step = 1 / 24
    const baselines = []
    for (const at of [seconds * 0.2, seconds * 0.4, seconds * 0.6, seconds * 0.8]) {
      const a = await grab(`a-${at.toFixed(2)}.png`, ['-ss', at.toFixed(3), '-i', file, '-frames:v', '1'])
      const b = await grab(`b-${at.toFixed(2)}.png`, ['-ss', (at + step).toFixed(3), '-i', file, '-frames:v', '1'])
      if (a && b) {
        const value = await delta(a, b)
        if (value !== null) baselines.push(value)
      }
    }
    baselines.sort((x, y) => x - y)
    const baselineDelta = baselines.length ? baselines[Math.floor(baselines.length / 2)] : null
    const ratio = baselineDelta ? Number((wrapDelta / baselineDelta).toFixed(2)) : null
    return { psnrDb, wrapDelta, baselineDelta, ratio }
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
    measureMotion(ffmpeg, file),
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
    // The wrap must read as one more ordinary frame step, not a cut. A
    // cross-fade within 3x the clip's own frame-to-frame change is a dissolve
    // nobody notices. Very still footage needs the second clause: when the
    // ordinary step is a fifth of a level, even a flawless dissolve is a large
    // multiple of it, while the absolute change stays far below anything an
    // eye can catch. 1.5 of 255 is 0.6% — well inside that.
    seamIsInvisible: seam.ratio === null
      ? false
      : seam.ratio <= 3 || (seam.wrapDelta ?? Infinity) <= 1.5,
    noBlackFrames: health.blackFrames === 0,
    // A hard cut shows as a large mean-absolute luma jump between frames.
    noCuts: health.maxFrameDelta === null ? true : health.maxFrameDelta < 12,
    // Translation when it is trustworthy, local motion when it is not.
    paceIsCalm: (pace.translationPercentPerSecond ?? pace.localPercentPerSecond ?? Infinity) <= PACE_BUDGET_PERCENT,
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
    const translation = result.pace.translationPercentPerSecond
    process.stdout.write(`  seam: wrap change ${result.seam.wrapDelta} vs ordinary frame step ${result.seam.baselineDelta}` +
      ` = ${result.seam.ratio}x · PSNR ${result.seam.psnrDb === Infinity ? 'inf' : result.seam.psnrDb?.toFixed(1)} dB\n`)
    process.stdout.write(`  pace: translation ${translation === null ? 'not measurable' : `${translation}%/s`}` +
      ` · local ${result.pace.localPercentPerSecond}%/s` +
      ` · confidence ${result.pace.confidence} ambiguity ${result.pace.ambiguity}\n`)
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
