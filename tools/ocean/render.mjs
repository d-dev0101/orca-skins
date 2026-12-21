#!/usr/bin/env node
// Maintainer tool: render the Open Sea ocean into the looping clip that ships
// as the `open-sea` skin.
//
// The ocean engine itself comes from the Open Sea project
// (https://github.com/d-dev0101/open-sea-skin, MIT). It is not vendored here;
// point this script at a checkout:
//
//   node tools/ocean/render.mjs --from /path/to/open-sea-skin
//
// It drives the engine on a virtual clock so every frame advances by exactly
// the same amount, then encodes a seamless loop with ffmpeg.
import { createServer } from 'node:http'
import { mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { run } from '../../src/media.mjs'
import { VIDEO_LIMITS } from '../../src/constants.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
}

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
  sea: arg('sea', '56'),
  time: arg('time', '55'),
  out: resolve(arg('out', join(repoRoot, 'skins/open-sea/assets'))),
}

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Open Sea render</title>
<link rel="stylesheet" href="./styles.css" />
<style>
  html, body { margin:0; height:100%; background:#02131f; overflow:hidden; }
  body > canvas { opacity:1 !important; }
  #vignette { opacity:1 !important; }
</style>
<script>
  // Virtual clock: the engine only ever sees the time we hand it, so each
  // captured frame is exactly one simulation step apart.
  (() => {
    let now = 0
    const origin = Date.now()
    performance.now = () => now
    Date.now = () => origin + now
    const pending = new Map()
    let nextId = 1
    globalThis.requestAnimationFrame = (callback) => { const id = nextId++; pending.set(id, callback); return id }
    globalThis.cancelAnimationFrame = (id) => { pending.delete(id) }
    globalThis.__advance = (deltaMs) => {
      now += deltaMs
      const callbacks = [...pending.entries()]
      pending.clear()
      for (const [, callback] of callbacks) callback(now)
      return now
    }
    globalThis.__virtualNow = () => now
  })()
</script>
</head>
<body>
  <div id="vignette" aria-hidden="true"></div>
  <script type="module" src="./ocean.js?skin=1&sea=__SEA__&t=__TIME__&auto=0"></script>
</body></html>`

async function serve(root) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://render').pathname)
      const target = pathname === '/' ? join(root, 'render.html') : join(root, pathname.slice(1))
      if (!target.startsWith(root)) { response.writeHead(403).end(); return }
      const body = await readFile(target)
      response.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
      response.end(body)
    } catch (error) {
      response.writeHead(error?.code === 'ENOENT' ? 404 : 500).end()
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port }
}

async function main() {
  const dist = join(options.from, 'native-dist')
  await stat(join(dist, 'ocean.js')).catch(() => {
    throw new Error(`Open Sea runtime not found at ${dist}. Pass --from /path/to/open-sea-skin`)
  })
  const { chromium } = await import('playwright')

  const work = join(tmpdir(), `orca-skins-ocean-${Date.now()}`)
  const frames = join(work, 'frames')
  await mkdir(frames, { recursive: true })
  await run('cp', ['-R', `${dist}/`, `${work}/site`])
  await writeFile(join(work, 'site', 'render.html'), PAGE.replace('__SEA__', options.sea).replace('__TIME__', options.time), 'utf8')

  const { server, port } = await serve(join(work, 'site'))
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width: options.width, height: options.height }, deviceScaleFactor: 1 })
    page.on('pageerror', error => process.stderr.write(`! page error: ${error.message}\n`))
    await page.goto(`http://127.0.0.1:${port}/render.html`, { waitUntil: 'load' })
    await page.locator('canvas').waitFor({ state: 'attached', timeout: 60_000 })

    const step = 1000 / 60
    process.stdout.write(`  warming up (${options.warmup} steps)\n`)
    for (let i = 0; i < options.warmup; i += 1) {
      await page.evaluate(ms => globalThis.__advance(ms), step)
    }
    await page.waitForTimeout(600)

    const total = Math.round(options.seconds * options.fps)
    const stepsPerFrame = Math.max(1, Math.round(60 / options.fps))
    process.stdout.write(`  capturing ${total} frames at ${options.fps} fps\n`)
    for (let index = 0; index < total; index += 1) {
      for (let s = 0; s < stepsPerFrame; s += 1) await page.evaluate(ms => globalThis.__advance(ms), step)
      await page.screenshot({ path: join(frames, `f-${String(index).padStart(5, '0')}.png`), animations: 'disabled' })
      if (index % 30 === 0) process.stdout.write(`    ${index}/${total}\n`)
    }

    await mkdir(options.out, { recursive: true })
    const master = join(work, 'master.mp4')
    const encode = await run(process.env.ORCA_SKINS_FFMPEG ?? 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-framerate', String(options.fps), '-i', join(frames, 'f-%05d.png'),
      '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', master,
    ])
    if (encode.code !== 0) throw new Error(`master encode failed: ${encode.stderr}`)

    const { loopFromVideo, makePoster } = await import('../../src/media.mjs')
    const loop = join(options.out, 'open-sea.mp4')
    const result = await loopFromVideo(master, loop, { seconds: Math.max(8, options.seconds - 2) })
    await makePoster(loop, join(options.out, 'open-sea.webp'), { seconds: 1 })
    process.stdout.write(`✓ ${loop} (${(result.bytes / 1024 / 1024).toFixed(2)} MB of ${VIDEO_LIMITS.maxBytes / 1024 / 1024} MB, ${result.width}x${result.height}, ${result.seconds}s)\n`)
  } finally {
    await browser.close().catch(() => {})
    server.close()
    await rm(work, { recursive: true, force: true })
  }
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
