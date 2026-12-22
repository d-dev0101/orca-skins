#!/usr/bin/env node
// Maintainer tool: render the Open Sea ocean into the looping clip that ships
// as the `open-sea` skin.
//
// The rendering itself lives in src/bake.mjs, which the panel's "Apply as
// wallpaper" button also calls, so the CLI and the button cannot drift apart.
//
// The ocean engine comes from the Open Sea project
// (https://github.com/d-dev0101/open-sea-skin, MIT). This tool points at a
// checkout of it:
//
//   node tools/ocean/render.mjs --from /path/to/open-sea-skin
//
// The plugin also vendors a copy, so the button needs no checkout.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bakeOcean } from '../../src/bake.mjs'
import { VIDEO_LIMITS } from '../../src/constants.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

const options = {
  from: resolve(arg('from', join(repoRoot, '..', 'open-sea-skin'))),
  width: Number(arg('width', 1920)),
  height: Number(arg('height', 1080)),
  fps: Number(arg('fps', 30)),
  seconds: Number(arg('seconds', 14)),
  warmup: Number(arg('warmup', 90)),
  sea: arg('sea', '45'),
  time: arg('time', '55'),
  // The live skin slowly orbits the camera (its DRIFT control). Baked into a
  // 30-second loop that rotation never returns to where it started, so the
  // loop can only ever cut. Off by default here; the panel's live preview
  // keeps DRIFT exactly as the original has it.
  drift: arg('drift', '0') === '1',
  out: resolve(arg('out', join(repoRoot, 'skins/open-sea/assets'))),
  // Keep the raw per-frame PNGs so the clip can be compared against the engine
  // that produced it, frame for frame, instead of by eye.
  keepFrames: arg('keep-frames', null),
  engine: arg('engine', null),
  headful: arg('headful', '0') === '1',
}

async function main() {
  let lastMessage = null
  const result = await bakeOcean({
    siteDir: join(options.from, 'native-dist'),
    outDir: options.out,
    sea: options.sea,
    time: options.time,
    drift: options.drift,
    width: options.width,
    height: options.height,
    fps: options.fps,
    seconds: options.seconds,
    warmup: options.warmup,
    executablePath: options.engine,
    headless: !options.headful,
    keepFrames: options.keepFrames,
    onProgress: ({ phase, message, fraction }) => {
      if (phase === 'capture') {
        if (fraction === undefined) return
        process.stdout.write(`\r  ${message}   `)
        if (fraction >= 1) process.stdout.write('\n')
        return
      }
      // Keyed on the message, not the phase, so "starting Google Chrome" is
      // actually shown rather than swallowed by the preceding launch line.
      if (message !== lastMessage) { process.stdout.write(`  ${message}\n`); lastMessage = message }
    },
  })

  if (!options.drift) process.stdout.write('  camera drift was disabled for a loopable clip\n')
  await mkdir(options.out, { recursive: true })
  await writeFile(join(options.out, 'render-manifest.json'), `${JSON.stringify({
    engine: options.from,
    renderedAt: new Date().toISOString(),
    request: { width: options.width, height: options.height, fps: options.fps, seconds: options.seconds, warmup: options.warmup, sea: options.sea, time: options.time, drift: options.drift },
    clip: { width: result.width, height: result.height, seconds: result.seconds, bytes: result.bytes, startInMaster: result.start, fadeSeconds: result.fade },
    frames: options.keepFrames ? resolve(options.keepFrames) : null,
    masterFrameForClipFrame: 'round((startInMaster + fadeSeconds) * fps) + n',
  }, null, 2)}\n`, 'utf8')
  if (options.keepFrames) process.stdout.write(`  kept ${result.frames} reference frames in ${resolve(options.keepFrames)}\n`)
  process.stdout.write(`✓ ${result.video} (${(result.bytes / 1024 / 1024).toFixed(2)} MB of ${VIDEO_LIMITS.maxBytes / 1024 / 1024} MB, ${result.width}x${result.height}, ${result.seconds}s)\n`)
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
