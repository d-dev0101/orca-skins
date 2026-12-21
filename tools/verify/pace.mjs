// Pace measurement shared by `verify.mjs` and `calibrate.mjs`.
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { run } from '../../src/media.mjs'
import { phaseCorrelate, gridMotion, CONFIDENCE_FLOOR, AMBIGUITY_CEILING } from './motion.mjs'

// Square because the FFT wants a power of two in both axes. The frame is
// squeezed into it, so an x displacement is still a fraction of frame width.
export const SIZE = 256

/** Grayscale frames at `fps`, as flat arrays of `SIZE`x`SIZE`. */
export async function grayFrames(ffmpeg, file, fps) {
  const out = join(tmpdir(), `orca-skins-pace-${process.pid}-${Date.now()}.raw`)
  const { code, stderr } = await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', file,
    '-vf', `fps=${fps},scale=${SIZE}:${SIZE},format=gray`,
    '-f', 'rawvideo', '-pix_fmt', 'gray', out,
  ])
  if (code !== 0) throw new Error(`frame extract failed: ${stderr.trim()}`)
  const bytes = await readFile(out)
  await rm(out, { force: true })
  const area = SIZE * SIZE
  const frames = []
  for (let offset = 0; offset + area <= bytes.length; offset += area) {
    const frame = new Float64Array(area)
    for (let i = 0; i < area; i += 1) frame[i] = bytes[offset + i]
    frames.push(frame)
  }
  return frames
}

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/**
 * Measure a clip's pace as a percentage of frame width per second, with
 * sampling one second apart so slow motion accumulates into something a
 * sub-pixel estimate can resolve.
 */
export async function measureMotion(ffmpeg, file, options = {}) {
  const baseline = options.baselineSeconds ?? 1
  const frames = await grayFrames(ffmpeg, file, `1/${baseline}`)
  if (frames.length < 3) return { translationPercentPerSecond: null, localPercentPerSecond: null, confidence: 0, samples: 0 }

  const translations = []
  const confidences = []
  const ambiguities = []
  const locals = []
  for (let index = 1; index < frames.length; index += 1) {
    const shift = phaseCorrelate(frames[index - 1], frames[index], SIZE)
    confidences.push(shift.confidence)
    ambiguities.push(shift.ambiguity)
    if (shift.confidence >= CONFIDENCE_FLOOR && shift.ambiguity <= AMBIGUITY_CEILING) {
      translations.push(Math.hypot(shift.dx, shift.dy))
    }
    const grid = gridMotion(frames[index - 1], frames[index], SIZE)
    if (grid.median !== null) locals.push(grid.median)
  }

  const toPercent = cells => Number((((cells / SIZE) * 100) / baseline).toFixed(3))
  const confidence = Number((median(confidences) ?? 0).toFixed(2))
  const trusted = translations.length >= Math.max(2, Math.floor((frames.length - 1) * 0.5))
  return {
    // null, not zero: "not measurable" and "very slow" are different answers.
    translationPercentPerSecond: trusted ? toPercent(median(translations)) : null,
    translationPeakPercentPerSecond: trusted ? toPercent(Math.max(...translations)) : null,
    localPercentPerSecond: locals.length ? toPercent(median(locals)) : null,
    localPeakPercentPerSecond: locals.length ? toPercent(Math.max(...locals)) : null,
    confidence,
    ambiguity: Number((median(ambiguities) ?? 1).toFixed(3)),
    confidentSamples: translations.length,
    samples: frames.length - 1,
    baselineSeconds: baseline,
  }
}
