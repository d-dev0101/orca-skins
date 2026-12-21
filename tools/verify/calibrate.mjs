#!/usr/bin/env node
// Calibrate the pace metric against clips whose motion we already know.
//
//   node tools/verify/calibrate.mjs
//
// Builds fixtures with ffmpeg — a still frame, pans at exactly 1% and 5% of
// frame width per second, a slow zoom with no translation, and a slow rotation
// — then measures them. A metric that cannot get these right cannot be trusted
// on the wallpapers, and a wallpaper must never be "fixed" to satisfy a broken
// measurement.
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { run, requireFfmpeg } from '../../src/media.mjs'
import { measureMotion } from './pace.mjs'

const WIDTH = 1280
const HEIGHT = 720
const SECONDS = 12
const FPS = 24

// A textured still to move around: noise has the detail a motion estimate
// needs, and a smooth gradient is the hard case that broke the old metric.
const TEXTURE = `color=c=black:s=${WIDTH * 2}x${HEIGHT * 2}:r=${FPS},geq=` +
  "r='128+100*sin(X/37)*sin(Y/53)+40*sin(X/11+Y/13)':" +
  "g='120+90*sin(X/41+1.3)*sin(Y/47)+35*sin(X/17-Y/7)':" +
  "b='140+80*sin(X/29-0.7)*sin(Y/61)+30*sin(X/23+Y/19)'"
// speed=0 matters: a gradient that animates itself is not a pure pan, and the
// fixture has to isolate exactly one motion.
const GRADIENT = `gradients=s=${WIDTH * 2}x${HEIGHT * 2}:r=${FPS}:c0=0x101a30:c1=0x7a4a90:c2=0xd08a60:n=3:speed=0`

async function fixture(ffmpeg, dir, name, filter, source = TEXTURE) {
  const file = join(dir, `${name}.mp4`)
  const { code, stderr } = await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', String(SECONDS), '-i', source,
    '-vf', filter,
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    file,
  ])
  if (code !== 0) throw new Error(`fixture ${name} failed: ${stderr.trim().split('\n').slice(-3).join('\n')}`)
  return file
}

// A pan of `percent`% of the output width per second, expressed in source
// pixels per second, as a crop window that walks across the oversized source.
function panFilter(percent) {
  const pixelsPerSecond = (percent / 100) * WIDTH
  return `crop=${WIDTH}:${HEIGHT}:x='${pixelsPerSecond.toFixed(4)}*t':y=0`
}

async function main() {
  const ffmpeg = await requireFfmpeg()
  const dir = join(tmpdir(), `orca-skins-calibrate-${Date.now()}`)
  await mkdir(dir, { recursive: true })
  try {
    const cases = [
      { name: 'still', expected: 0, tolerance: 0.15, filter: `crop=${WIDTH}:${HEIGHT}:0:0` },
      { name: 'pan-1pct', expected: 1, tolerance: 0.2, filter: panFilter(1) },
      { name: 'pan-2pct', expected: 2, tolerance: 0.25, filter: panFilter(2) },
      { name: 'pan-5pct', expected: 5, tolerance: 0.5, filter: panFilter(5) },
      {
        name: 'gradient-still',
        expected: 0,
        tolerance: 0.15,
        filter: `crop=${WIDTH}:${HEIGHT}:0:0`,
        source: `gradients=s=${WIDTH * 2}x${HEIGHT * 2}:r=${FPS}:c0=0x101a30:c1=0x7a4a90:n=2:speed=0`,
      },
      {
        // A near-featureless gradient has no detail to lock onto. "Not
        // measurable" is the correct answer here, not a confident wrong one;
        // the grid estimate is what carries this case.
        name: 'gradient-pan-1pct',
        expectedOrUnmeasurable: 1,
        tolerance: 0.4,
        filter: panFilter(1),
        source: GRADIENT,
      },
      // Zoom and rotation have no net translation: the global estimate should
      // decline to answer, and the grid estimate should still see motion.
      // Centred, or zoompan walks toward the top-left and becomes a pan.
      { name: 'zoom-slow', expectedGlobal: 0, expectLocalMotion: true, filter: `crop=${WIDTH}:${HEIGHT}:0:0,zoompan=z='1+0.0015*in':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${WIDTH}x${HEIGHT}:fps=${FPS}` },
      { name: 'rotate-slow', expectedGlobal: 0, expectLocalMotion: true, filter: `crop=${WIDTH}:${HEIGHT}:0:0,rotate=0.02*t:ow=${WIDTH}:oh=${HEIGHT}` },
    ]

    const results = []
    let failures = 0
    for (const testCase of cases) {
      const file = await fixture(ffmpeg, dir, testCase.name, testCase.filter, testCase.source)
      const motion = await measureMotion(ffmpeg, file)
      const measured = motion.translationPercentPerSecond
      let verdict
      if (testCase.expectLocalMotion) {
        const localOk = (motion.localPercentPerSecond ?? 0) > 0.2
        const globalOk = measured === null || Math.abs(measured) < 0.6
        verdict = localOk && globalOk
        process.stdout.write(
          `${testCase.name.padEnd(20)} global ${measured === null ? 'not measurable' : `${measured}%/s`}` +
          ` · local ${motion.localPercentPerSecond}%/s · confidence ${motion.confidence}` +
          ` → ${verdict ? '✓' : '✗ expected local motion with no net translation'}\n`)
      } else if (testCase.expectedOrUnmeasurable !== undefined) {
        const close = measured !== null && Math.abs(measured - testCase.expectedOrUnmeasurable) <= testCase.tolerance
        verdict = measured === null || close
        process.stdout.write(
          `${testCase.name.padEnd(20)} expected ${testCase.expectedOrUnmeasurable}%/s or "not measurable" · measured ` +
          `${measured === null ? 'not measurable' : `${measured}%/s`} · local ${motion.localPercentPerSecond}%/s · confidence ${motion.confidence}` +
          ` → ${verdict ? '✓' : '✗ confidently wrong'}\n`)
        if (!verdict) failures += 1
        results.push({ ...testCase, measured, motion, passed: verdict })
        continue
      } else {
        verdict = measured !== null && Math.abs(measured - testCase.expected) <= testCase.tolerance
        process.stdout.write(
          `${testCase.name.padEnd(20)} expected ${testCase.expected}%/s · measured ${measured === null ? 'not measurable' : `${measured}%/s`}` +
          ` · confidence ${motion.confidence}` +
          ` → ${verdict ? '✓' : `✗ off by more than ${testCase.tolerance}`}\n`)
      }
      if (!verdict) failures += 1
      results.push({ ...testCase, measured, motion, passed: verdict })
    }

    const report = join(dir, 'calibration.json')
    await writeFile(report, `${JSON.stringify(results, null, 2)}\n`, 'utf8')
    process.stdout.write(`\n${failures ? `✗ ${failures} calibration case(s) failed` : '✓ the pace metric is calibrated'}\n`)
    const { copyFile } = await import('node:fs/promises')
    const { paths } = await import('../../src/paths.mjs')
    await mkdir(join(paths.home, 'verify'), { recursive: true })
    await copyFile(report, join(paths.home, 'verify', 'calibration.json'))
    process.stdout.write(`report: ${join(paths.home, 'verify', 'calibration.json')}\n`)
    if (failures) process.exitCode = 1
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
