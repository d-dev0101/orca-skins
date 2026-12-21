#!/usr/bin/env node
// Render a few frames of a scene and report anything it logged.
//
//   node tools/scene/shot.mjs --scene scenes/aurora --out /tmp/shots
//
// A fast loop for looking at a scene while building it: serve the folder,
// open it in Chromium with WebGPU, step a virtual clock, screenshot at a few
// times, and print every console message and page error.
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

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
  const sceneDir = resolve(arg('scene', join(repoRoot, 'scenes/aurora')))
  const outDir = resolve(arg('out', '/tmp/orca-probe/scene-shots'))
  const at = (arg('at', '0,8,16,24')).split(',').map(Number)
  const warmup = Number(arg('warmup', 120))
  const width = Number(arg('width', 1600))
  const height = Number(arg('height', 900))
  await mkdir(outDir, { recursive: true })

  const { server, port } = await serve(sceneDir)
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu', '--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    page.on('console', message => process.stdout.write(`  [${message.type()}] ${message.text()}\n`))
    page.on('pageerror', error => process.stdout.write(`  [pageerror] ${error.message}\n`))
    await page.addInitScript(CLOCK)
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' })

    const step = 1000 / 60
    for (let i = 0; i < warmup; i += 1) await page.evaluate(ms => globalThis.__advance(ms), step)
    await page.waitForTimeout(1500)

    const loaderState = await page.evaluate(() => {
      const node = document.getElementById('loader')
      return { done: node?.classList.contains('done'), error: node?.classList.contains('error'), title: document.getElementById('loader-title')?.textContent, status: document.getElementById('loader-status')?.textContent }
    })
    process.stdout.write(`  loader: ${JSON.stringify(loaderState)}\n`)

    let elapsed = 0
    for (const seconds of at) {
      while (elapsed < seconds) { await page.evaluate(ms => globalThis.__advance(ms), step); elapsed += step / 1000 }
      await page.waitForTimeout(220)
      const file = join(outDir, `${sceneDir.split('/').pop()}-t${String(Math.round(seconds)).padStart(2, '0')}.png`)
      await page.screenshot({ path: file })
      process.stdout.write(`  ${file}\n`)
    }
  } finally {
    await browser.close().catch(() => {})
    server.close()
  }
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
