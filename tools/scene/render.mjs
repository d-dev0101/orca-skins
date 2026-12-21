#!/usr/bin/env node
// Bake any scene in `scenes/` into a wallpaper loop.
//
//   node tools/scene/render.mjs --scene scenes/aurora --out skins/aurora/assets --name aurora
//
// Same method as the ocean renderer: serve the folder, drive it on a virtual
// clock so every frame is exactly one simulation step apart and the render is
// reproducible, screenshot each frame, then cut a seamless loop with ffmpeg.
// The overlay UI is hidden — it belongs to the live scene, not the wallpaper.
import { createServer } from 'node:http'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { run } from '../../src/media.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
}

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

const options = {
  scene: resolve(arg('scene', join(repoRoot, 'scenes/aurora'))),
  name: arg('name', null),
  out: arg('out', null),
  width: Number(arg('width', 1920)),
  height: Number(arg('height', 1080)),
  fps: Number(arg('fps', 24)),
  seconds: Number(arg('seconds', 36)),
  warmup: Number(arg('warmup', 150)),
  drift: arg('drift', '0') === '1',
}
options.name ??= options.scene.split('/').pop()
options.out = resolve(options.out ?? join(repoRoot, 'skins', options.name, 'assets'))

const CLOCK = `
(() => {
  let now = 0
  const origin = Date.now()
  performance.now = () => now
  Date.now = () => origin + now
  const pending = new Map()
  let nextId = 1
  globalThis.requestAnimationFrame = (cb) => { const id = nextId++; pending.set(id, cb); return id }
  globalThis.cancelAnimationFrame = (id) => { pending.delete(id) }
  globalThis.__advance = (ms) => {
    now += ms
    const callbacks = [...pending.entries()]
    pending.clear()
    for (const [, cb] of callbacks) cb(now)
    return now
  }
})()
`

// A wallpaper has no chrome, and the camera must not drift: over 30 seconds a
// slow orbit never returns to where it started, so the loop could only cut.
const BAKE = `
(() => {
  const style = document.createElement('style')
  style.textContent = '#ui,#hint,#loader,#fps{display:none !important}'
  document.documentElement.append(style)
})()
`

async function serve(root) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://scene').pathname)
      const target = pathname === '/' ? join(root, 'index.html') : join(root, pathname.slice(1))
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
  const { chromium } = await import('playwright')
  const work = join(tmpdir(), `orca-skins-scene-${Date.now()}`)
  const frames = join(work, 'frames')
  await mkdir(frames, { recursive: true })

  const { server, port } = await serve(options.scene)
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width: options.width, height: options.height }, deviceScaleFactor: 1 })
    page.on('pageerror', error => process.stderr.write(`! page error: ${error.message}\n`))
    await page.addInitScript(CLOCK)
    await page.addInitScript(BAKE)
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })
    await page.locator('canvas').waitFor({ state: 'attached', timeout: 60_000 })
    if (!options.drift) {
      // Stop the orbit without touching the scene's source.
      await page.evaluate(() => {
        const stop = () => { try { globalThis.__controls && (globalThis.__controls.autoRotate = false) } catch {} }
        stop()
        document.getElementById('drift')?.click()
      })
    }

    const step = 1000 / 60
    process.stdout.write(`  warming up (${options.warmup} steps)\n`)
    for (let i = 0; i < options.warmup; i += 1) await page.evaluate(ms => globalThis.__advance(ms), step)
    await page.waitForTimeout(900)

    const total = Math.round(options.seconds * options.fps)
    const stepsPerFrame = Math.max(1, Math.round(60 / options.fps))
    process.stdout.write(`  capturing ${total} frames at ${options.fps} fps\n`)
    for (let index = 0; index < total; index += 1) {
      for (let s = 0; s < stepsPerFrame; s += 1) await page.evaluate(ms => globalThis.__advance(ms), step)
      await page.screenshot({ path: join(frames, `f-${String(index).padStart(5, '0')}.png`), animations: 'disabled' })
      if (index % 60 === 0) process.stdout.write(`    ${index}/${total}\n`)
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
    const loop = join(options.out, `${options.name}.mp4`)
    const result = await loopFromVideo(master, loop, {
      seconds: Math.max(30, options.seconds - 4),
      profile: { width: options.width, height: options.height, fps: options.fps, seconds: options.seconds, budgetBytes: 7 * 1024 * 1024, preset: 'slow' },
    })
    await makePoster(loop, join(options.out, `${options.name}.webp`), { seconds: 1 })
    await writeFile(join(options.out, 'render-manifest.json'), `${JSON.stringify({
      scene: options.scene, renderedAt: new Date().toISOString(), request: options, clip: result,
    }, null, 2)}\n`, 'utf8')
    process.stdout.write(`✓ ${loop} (${(result.bytes / 1024 / 1024).toFixed(2)} MB, ${result.width}x${result.height}, ${result.seconds}s)\n`)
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
