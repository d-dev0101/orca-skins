#!/usr/bin/env node
// What the wallpaper actually costs, measured rather than estimated.
//
//   node tools/perf/decode.mjs [--seconds 45] [--out <dir>]
//
// Two numbers per clip, because they answer different questions:
//
//   decode ratio   `ffmpeg -benchmark` decoding the clip with no output: CPU
//                  seconds per second of playback. Browser-independent, so it
//                  is the number to compare profiles with.
//   browser cost   a headless Chromium looping the same clip in a <video>,
//                  sampled with `ps`. Closer to what Orca does, and sampled
//                  again with the video paused, which is what Orca's renderer
//                  does the moment its window loses focus.
//
// This is a headless environment, not Orca's own process. Treat it as the
// relative cost of the profiles; the absolute figure inside Orca needs a
// measurement there.
import { mkdir, readdir, writeFile, stat } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run, requireFfmpeg, probe } from '../../src/media.mjs'
import { paths } from '../../src/paths.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

/** CPU seconds ffmpeg spends decoding, per second of playback. */
async function decodeRatio(ffmpeg, file) {
  const info = await probe(file)
  const { stderr } = await run(ffmpeg, ['-hide_banner', '-benchmark', '-i', file, '-f', 'null', '-'])
  const match = /utime=([0-9.]+)s\s+stime=([0-9.]+)s/.exec(stderr)
  if (!match || !info.seconds) return null
  const cpu = Number(match[1]) + Number(match[2])
  return { cpuSeconds: Number(cpu.toFixed(3)), clipSeconds: info.seconds, ratio: Number((cpu / info.seconds).toFixed(4)) }
}

/**
 * Renderer CPU time over a window, read from Chromium's own Performance
 * metrics over CDP. More exact than sampling `ps`, and it attributes the cost
 * to the page rather than to the whole browser.
 */
async function rendererCpu(page, seconds) {
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  const read = async () => {
    const { metrics } = await session.send('Performance.getMetrics')
    const pick = (name) => metrics.find(metric => metric.name === name)?.value ?? 0
    return { task: pick('TaskDuration'), wall: pick('Timestamp'), frames: pick('Frames') }
  }
  const before = await read()
  await new Promise(resolve => setTimeout(resolve, seconds * 1000))
  const after = await read()
  await session.detach().catch(() => {})
  const wall = after.wall - before.wall
  const cpu = after.task - before.task
  return {
    windowSeconds: Number(wall.toFixed(2)),
    cpuSeconds: Number(cpu.toFixed(3)),
    percentOfOneCore: wall > 0 ? Number(((cpu / wall) * 100).toFixed(2)) : null,
    framesPerSecond: wall > 0 ? Number(((after.frames - before.frames) / wall).toFixed(1)) : null,
  }
}

async function browserCost(file, seconds) {
  // Chromium will not load a file:// video into a page made with setContent,
  // so the clip is served over loopback like every other tool here does.
  const { createServer } = await import('node:http')
  const { readFile } = await import('node:fs/promises')
  const server = createServer(async (request, response) => {
    try {
      const body = await readFile(file)
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': body.length, 'cache-control': 'no-store' })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/clip.mp4`

  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:#000">
      <video id="v" src="${url}" muted loop playsinline autoplay
             style="position:fixed;inset:0;width:100%;height:100%;object-fit:cover"></video>
    </body></html>`)
    await page.waitForFunction(() => document.getElementById('v')?.readyState >= 3, null, { timeout: 30_000 })
    const playing = await rendererCpu(page, seconds)
    // Headless Chromium has no compositor, so a <video> is decoded lazily or
    // not at all and the main thread stays idle. Zero frames means the number
    // measures nothing; say so rather than report a flattering 0.08%.
    playing.measurable = (playing.framesPerSecond ?? 0) > 1
    // Pausing is what Orca's renderer does when its window loses focus.
    await page.evaluate(() => document.getElementById('v').pause())
    const paused = await rendererCpu(page, Math.max(10, Math.round(seconds / 3)))
    return { playing, paused }
  } finally {
    await browser.close().catch(() => {})
    server.close()
  }
}

async function main() {
  const ffmpeg = await requireFfmpeg()
  const seconds = Number(arg('seconds', 45))
  const outDir = resolve(arg('out', join(paths.home, 'perf')))
  await mkdir(outDir, { recursive: true })

  const mediaDir = join(paths.plugin, 'media')
  const clips = []
  for (const entry of await readdir(mediaDir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue
    const file = join(mediaDir, entry.name, 'loop.mp4')
    if (await stat(file).then(() => true, () => false)) clips.push({ id: entry.name, file })
  }
  if (!clips.length) throw new Error(`no clips under ${mediaDir}; run \`orca-skins build\` first`)

  const results = []
  for (const clip of clips) {
    const decode = await decodeRatio(ffmpeg, clip.file)
    process.stdout.write(`${clip.id}\n  decode ${decode?.cpuSeconds}s CPU for ${decode?.clipSeconds}s of video = ${decode ? (decode.ratio * 100).toFixed(1) : '?'}% of one core\n`)
    results.push({ ...clip, decode })
  }

  // The browser measurement is slow, so it runs on the heaviest clip only.
  const heaviest = results.reduce((worst, row) => (row.decode?.ratio ?? 0) > (worst?.decode?.ratio ?? -1) ? row : worst, null)
  if (heaviest) {
    process.stdout.write(`\nbrowser playback, ${heaviest.id}, ${seconds}s sample\n`)
    const browser = await browserCost(heaviest.file, seconds)
    heaviest.browser = browser
    if (browser) {
      if (browser.playing.measurable) {
        process.stdout.write(`  playing  ${browser.playing.cpuSeconds}s CPU over ${browser.playing.windowSeconds}s = ${browser.playing.percentOfOneCore}% of one core, ${browser.playing.framesPerSecond} fps\n`)
        process.stdout.write(`  paused   ${browser.paused.cpuSeconds}s CPU over ${browser.paused.windowSeconds}s = ${browser.paused.percentOfOneCore}% of one core\n`)
      } else {
        process.stdout.write('  not measurable here: headless Chromium has no compositor, so the video never presents a frame\n')
        process.stdout.write('  use the ffmpeg decode ratio above to compare profiles, and measure inside Orca for an absolute figure\n')
      }
    }
  }

  const report = join(outDir, 'decode.json')
  await writeFile(report, `${JSON.stringify({
    measuredAt: new Date().toISOString(),
    note: 'headless environment, not inside Orca; use for relative comparison between profiles',
    sampleSeconds: seconds,
    results,
  }, null, 2)}\n`, 'utf8')
  process.stdout.write(`\nreport: ${report}\n`)
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
