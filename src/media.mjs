// Turning any wallpaper into the small, looping, audio-free H.264 clip that
// Orca's theme `background.videoPath` accepts.
import { spawn } from 'node:child_process'
import { mkdir, rm, stat, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { VIDEO_LIMITS, VIDEO_TARGET, POSTER_TARGET } from './constants.mjs'

const FFMPEG_CANDIDATES = [
  process.env.ORCA_SKINS_FFMPEG,
  'ffmpeg',
  '/opt/homebrew/bin/ffmpeg',
  '/usr/local/bin/ffmpeg',
  `${process.env.HOME ?? ''}/.local/bin/ffmpeg`,
].filter(Boolean)

let cachedFfmpeg

export function run(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', chunk => { stdout += chunk })
    child.stderr?.on('data', chunk => { stderr += chunk })
    child.on('error', error => resolve({ code: -1, stdout, stderr: String(error?.message ?? error) }))
    child.on('close', code => resolve({ code: code ?? -1, stdout, stderr }))
  })
}

/** Like `run`, but streams ffmpeg's `-progress` lines out as they arrive. */
export function runProgress(command, args, onProgress) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let pending = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      pending += chunk
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const [key, value] = line.split('=')
        if (key === 'out_time_ms' && Number.isFinite(Number(value))) onProgress?.(Number(value) / 1_000_000)
      }
    })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => resolve({ code: -1, stdout, stderr: String(error?.message ?? error) }))
    child.on('close', code => resolve({ code: code ?? -1, stdout, stderr }))
  })
}

export async function findFfmpeg() {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg
  for (const candidate of FFMPEG_CANDIDATES) {
    const { code } = await run(candidate, ['-hide_banner', '-version'])
    if (code === 0) { cachedFfmpeg = candidate; return candidate }
  }
  cachedFfmpeg = null
  return null
}

export async function requireFfmpeg() {
  const ffmpeg = await findFfmpeg()
  if (!ffmpeg) {
    throw new Error(
      'ffmpeg not found. Install it (brew install ffmpeg) or set ORCA_SKINS_FFMPEG=/path/to/ffmpeg.\n' +
      '未找到 ffmpeg，请先安装（brew install ffmpeg）或设置 ORCA_SKINS_FFMPEG。',
    )
  }
  return ffmpeg
}

/** ffprobe is not always installed; parse what `ffmpeg -i` prints instead. */
export async function probe(path) {
  const ffmpeg = await requireFfmpeg()
  const { stderr } = await run(ffmpeg, ['-hide_banner', '-probesize', '200M', '-analyzeduration', '200M', '-i', path])
  const size = /,\s(\d{2,5})x(\d{2,5})(?:[\s,[]|$)/m.exec(stderr)
  const duration = /Duration:\s(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  const groups = [...stderr.matchAll(/Stream group #0:(\d+)/g)].map(match => Number(match[1]))
  return {
    width: size ? Number(size[1]) : null,
    height: size ? Number(size[2]) : null,
    seconds: duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null,
    streamGroups: groups.length ? Math.max(...groups) + 1 : 0,
    raw: stderr,
  }
}

/** Largest even-sided box that keeps the aspect ratio inside Orca's limits. */
export function fitBox(width, height, target = VIDEO_TARGET) {
  // `target` may be a profile: it only needs `width` and `height`.
  const srcW = width && width > 0 ? width : target.width
  const srcH = height && height > 0 ? height : target.height
  const ratio = srcW / srcH
  let w = Math.min(srcW, target.width)
  let h = Math.round(w / ratio)
  if (h > target.height) { h = target.height; w = Math.round(h * ratio) }
  if (w * h > VIDEO_LIMITS.maxPixels) {
    const scale = Math.sqrt(VIDEO_LIMITS.maxPixels / (w * h))
    w = Math.floor(w * scale); h = Math.floor(h * scale)
  }
  if (w < VIDEO_LIMITS.minWidth) { w = VIDEO_LIMITS.minWidth; h = Math.round(w / ratio) }
  if (h < VIDEO_LIMITS.minHeight) { h = VIDEO_LIMITS.minHeight; w = Math.round(h * ratio) }
  return { width: w - (w % 2), height: h - (h % 2) }
}

function encodeArgs(bitrateKbps, preset = 'medium') {
  return [
    // H.264 High, no audio, no metadata: plays on every platform Orca runs on,
    // without relying on the user's system codecs.
    '-an', '-sn', '-dn', '-map_metadata', '-1',
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-preset', preset,
    '-b:v', `${bitrateKbps}k`,
    '-maxrate', `${Math.round(bitrateKbps * 1.25)}k`,
    '-bufsize', `${Math.round(bitrateKbps * 2)}k`,
    '-movflags', '+faststart',
  ]
}

async function fileSize(path) {
  try { return (await stat(path)).size } catch { return 0 }
}

/**
 * Encode with a computed bitrate, then shrink until the file is inside
 * Orca's 8 MiB ceiling. Three attempts is plenty in practice.
 */
async function encodeUntilItFits(ffmpeg, inputArgs, filter, output, seconds, options = {}) {
  const profile = options.profile ?? VIDEO_TARGET
  const budget = Math.min(profile.budgetBytes ?? VIDEO_TARGET.budgetBytes, VIDEO_LIMITS.maxBytes - 256 * 1024)
  const fps = Math.min(profile.fps ?? VIDEO_TARGET.fps, VIDEO_TARGET.fps)
  let bitrate = Math.floor((budget * 8) / seconds / 1000)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const args = ['-hide_banner', '-loglevel', 'error', '-y', ...inputArgs]
    if (filter) args.push('-filter_complex', filter, '-map', '[v]')
    args.push('-r', String(fps), ...encodeArgs(bitrate, profile.preset), '-progress', 'pipe:1', '-nostats', output)
    const { code, stderr } = await run2(ffmpeg, args, options.onEncodeProgress
      ? seconds_ => options.onEncodeProgress(Math.min(1, seconds_ / seconds))
      : null)
    if (code !== 0) throw new Error(`ffmpeg failed: ${stderr.trim().split('\n').slice(-4).join('\n')}`)
    const size = await fileSize(output)
    if (size > 0 && size <= VIDEO_LIMITS.maxBytes) return { bytes: size, bitrate, fps }
    bitrate = Math.floor(bitrate * 0.65)
  }
  const size = await fileSize(output)
  if (size > VIDEO_LIMITS.maxBytes) throw new Error(`could not fit the clip into ${VIDEO_LIMITS.maxBytes} bytes`)
  return { bytes: size, bitrate, fps }
}

/**
 * Cut a seamless loop out of a longer video: the clip ends by cross-fading
 * back into its own first frames, so Orca's loop has no visible cut.
 */
export async function loopFromVideo(source, output, options = {}) {
  const ffmpeg = await requireFfmpeg()
  const profile = options.profile ?? VIDEO_TARGET
  const onProgress = options.onProgress ?? (() => {})
  const remote = /^https?:\/\//i.test(source)

  const info = options.probe ?? await probe(source)
  const { width, height } = fitBox(info.width, info.height, profile)
  const available = info.seconds && info.seconds > 4 ? info.seconds : (profile.seconds ?? 30) + 4

  // A long, gentle cross-fade. This is a wallpaper behind code, not a trailer:
  // the seam has to be invisible and nothing may ever cut.
  const fade = Math.min(3, Math.max(1.2, available / 24))
  const duration = Math.min(options.seconds ?? profile.seconds ?? 30, Math.max(6, available - fade - 0.5))
  // Take the middle of the clip. Openings and endings are where fades and
  // camera settles live; the middle is the steadiest part of a shot.
  const start = Math.max(0, (available - duration - fade) / 2)

  const scale = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    `fps=${Math.min(profile.fps ?? VIDEO_TARGET.fps, VIDEO_TARGET.fps)}`,
    'format=yuv420p',
  ].join(',')
  const filter = [
    `[0:v]${scale},split=3[s0][s1][s2]`,
    `[s0]trim=start=${fade.toFixed(3)}:end=${duration.toFixed(3)},setpts=PTS-STARTPTS[body]`,
    `[s1]trim=start=${duration.toFixed(3)}:end=${(duration + fade).toFixed(3)},setpts=PTS-STARTPTS[tail]`,
    `[s2]trim=start=0:end=${fade.toFixed(3)},setpts=PTS-STARTPTS[head]`,
    `[tail][head]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=0[seam]`,
    '[body][seam]concat=n=2:v=1:a=0[v]',
  ].join(';')

  // Seek before -i so a remote source only pulls the bytes it needs, and cap
  // the read so ffmpeg never walks the rest of a 300 MB original.
  const inputArgs = [
    '-probesize', '200M', '-analyzeduration', '200M',
    ...(remote ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '10'] : []),
    '-ss', start.toFixed(3),
    '-t', (duration + fade + 0.5).toFixed(3),
    '-i', source,
  ]
  const result = await encodeUntilItFits(ffmpeg, inputArgs, filter, output, duration, {
    profile,
    onEncodeProgress: options.onEncodeProgress,
  })
  onProgress(`编码完成 / encoded ${(result.bytes / 1024 / 1024).toFixed(2)} MB`)
  return { ...result, width, height, seconds: Number(duration.toFixed(2)), start: Number(start.toFixed(2)) }
}

/** Extract every still packed into a multi-image HEIC (Apple dynamic desktops). */
export async function extractHeicFrames(source, dir) {
  const ffmpeg = await requireFfmpeg()
  await mkdir(dir, { recursive: true })
  const info = await probe(source)
  const count = Math.max(1, info.streamGroups || 1)
  const frames = []
  for (let index = 0; index < count; index += 1) {
    const out = join(dir, `frame-${String(index).padStart(3, '0')}.png`)
    const { code } = await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-probesize', '200M', '-analyzeduration', '200M', '-i', source,
      '-map', count > 1 ? `0:g:${index}` : '0:v:0',
      '-frames:v', '1', '-update', '1', out,
    ])
    if (code === 0) frames.push(out)
  }
  if (!frames.length) throw new Error(`could not read any image out of ${source}`)
  return frames
}

/**
 * Build a slow cross-fading loop out of a dynamic desktop's frames, so a
 * time-of-day HEIC becomes a real moving background.
 */
export async function loopFromHeic(source, output, options = {}) {
  const ffmpeg = await requireFfmpeg()
  const work = join(tmpdir(), `orca-skins-heic-${process.pid}-${Date.now()}`)
  try {
    const frames = await extractHeicFrames(source, work)
    if (frames.length < 2) return { frames, still: frames[0] }
    const profile = options.profile ?? VIDEO_TARGET
    const first = await probe(frames[0])
    const { width, height } = fitBox(first.width, first.height, profile)
    const duration = options.seconds ?? profile.seconds ?? VIDEO_TARGET.seconds
    const sequence = [...frames, frames[0]] // close the loop on the first frame
    const clip = duration / frames.length
    const fade = Math.min(clip * 0.9, Math.max(0.8, clip / 2))
    const hold = clip + fade
    const inputs = sequence.flatMap(frame => ['-loop', '1', '-t', hold.toFixed(3), '-i', frame])
    const parts = sequence.map((_, index) =>
      `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${Math.min(profile.fps ?? VIDEO_TARGET.fps, VIDEO_TARGET.fps)},format=yuv420p,setpts=PTS-STARTPTS[v${index}]`)
    let previous = 'v0'
    for (let index = 1; index < sequence.length; index += 1) {
      const label = index === sequence.length - 1 ? 'v' : `x${index}`
      const offset = index * (hold - fade)
      parts.push(`[${previous}][v${index}]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=${offset.toFixed(3)}[${label}]`)
      previous = label
    }
    const total = sequence.length * hold - (sequence.length - 1) * fade
    const result = await encodeUntilItFits(ffmpeg, inputs, parts.join(';'), output, total, { profile, onEncodeProgress: options.onEncodeProgress })
    return { ...result, width, height, seconds: Number(total.toFixed(2)), frames }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** The still Orca paints before the video starts, and whenever it cannot play. */
export async function makePoster(source, output, options = {}) {
  const ffmpeg = await requireFfmpeg()
  const info = await probe(source)
  const { width } = fitBox(info.width, info.height, { width: POSTER_TARGET.width, height: POSTER_TARGET.width })
  const seek = options.seconds ? ['-ss', String(options.seconds)] : []
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-probesize', '200M', '-analyzeduration', '200M',
    ...seek, '-i', source,
  ]
  if (options.streamGroup !== undefined) args.push('-map', `0:g:${options.streamGroup}`)
  args.push('-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', String(POSTER_TARGET.quality), '-update', '1', output)
  const { code, stderr } = await run(ffmpeg, args)
  if (code !== 0) throw new Error(`poster failed: ${stderr.trim().split('\n').slice(-3).join('\n')}`)
  return { bytes: await fileSize(output), width }
}

/** Average colour of an image, used to tint a skin's theme tokens. */
export async function sampleColors(image, grid = 3) {
  const ffmpeg = await requireFfmpeg()
  const raw = join(tmpdir(), `orca-skins-rgb-${process.pid}-${Date.now()}.rgb`)
  try {
    const { code } = await run(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', image,
      '-vf', `scale=${grid}:${grid}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw,
    ])
    if (code !== 0) return []
    const { readFile } = await import('node:fs/promises')
    const bytes = await readFile(raw)
    const colors = []
    for (let offset = 0; offset + 2 < bytes.length; offset += 3) {
      colors.push([bytes[offset], bytes[offset + 1], bytes[offset + 2]])
    }
    return colors
  } finally {
    await rm(raw, { force: true })
  }
}

export async function listFrames(dir) {
  try { return (await readdir(dir)).filter(name => name.endsWith('.png')).sort() } catch { return [] }
}

export { writeFile }

/** `run`, optionally with ffmpeg progress callbacks. */
function run2(command, args, onProgress) {
  return onProgress ? runProgress(command, args, onProgress) : run(command, args)
}
