#!/usr/bin/env node
// Render what a built skin looks like, using Orca's own background CSS and the
// same <video> element its renderer creates.
//
//   node tools/preview/preview.mjs --out docs/mockups
//
// THIS IS A MOCKUP. The wallpaper in it is real — the actual clip, decoded by
// Chromium, under the exact CSS Orca's renderer applies. The interface around
// it is NOT: the sidebar, terminal and agent list are drawn by this file to
// show how the wallpaper reads behind a working window. Every image it writes
// is named `*-mockup.png`, carries a "SIMULATED UI" badge, and belongs in
// docs/mockups/, never in docs/screenshots/, which is for real captures only.
import { createServer } from 'node:http'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { paths } from '../../src/paths.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
}

// Taken verbatim from Orca 1.4.317's client stylesheet.
const ORCA_CSS = `
:root[data-theme-background] body {
  --orca-theme-background-veil: color-mix(in srgb, var(--background) calc(100% - var(--orca-theme-background-opacity) * 100%), transparent);
  background-image: linear-gradient(var(--orca-theme-background-veil) 0 0), var(--orca-theme-background-image);
  background-size: auto, var(--orca-theme-background-size);
  background-repeat: no-repeat, var(--orca-theme-background-repeat);
  background-position: center, var(--orca-theme-background-position);
}
.theme-background-video { z-index: -1; pointer-events: none; visibility: hidden; background-color: var(--background); position: fixed; inset: 0; }
.theme-background-video[data-ready] { visibility: visible; }
.theme-background-video > video {
  object-fit: var(--orca-theme-background-video-fit);
  object-position: var(--orca-theme-background-position);
  width: 100%; height: 100%;
  opacity: var(--orca-theme-background-opacity);
}
`

const SIZE_MAP = { cover: ['cover', 'no-repeat', 'cover'], contain: ['contain', 'no-repeat', 'contain'], tile: ['auto', 'repeat', 'cover'] }

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

function page(theme, surfaceOpacity) {
  const background = theme.background
  const [size, repeat, fit] = SIZE_MAP[background.size ?? 'cover']
  const tokens = Object.entries(theme.tokens).map(([key, value]) => `  ${key}: ${value};`).join('\n')
  return `<!DOCTYPE html>
<html lang="en" data-theme-background class="${theme.base}">
<head><meta charset="utf-8" />
<style>
:root {
${tokens}
  --orca-theme-background-image: url("${background.path}");
  --orca-theme-background-size: ${size};
  --orca-theme-background-repeat: ${repeat};
  --orca-theme-background-video-fit: ${fit};
  --orca-theme-background-position: ${background.position ?? 'center'};
  --orca-theme-background-opacity: ${background.opacity ?? 1};
  --orca-theme-background-surface-opacity: ${surfaceOpacity};
  font-family: -apple-system, system-ui, sans-serif;
}
${ORCA_CSS}
html, body { margin: 0; height: 100%; color: var(--foreground); }
.chrome { display: grid; grid-template-columns: 236px 1fr 300px; height: 100%; gap: 1px; }
.pane {
  background: color-mix(in srgb, var(--background) calc(var(--orca-theme-background-surface-opacity) * 100%), transparent);
  padding: 18px 20px; overflow: hidden; backdrop-filter: blur(2px);
}
h1 { font-size: 15px; margin: 0 0 14px; letter-spacing: .01em; }
.row { font-size: 12.5px; padding: 7px 10px; border-radius: 7px; opacity: .85; }
.row.on { background: color-mix(in srgb, var(--primary) 26%, transparent); opacity: 1; }
.term { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.75; }
.term .p { color: var(--primary); }
.muted { opacity: .62; font-size: 11.5px; }
.badge {
  position: fixed; right: 0; bottom: 0; z-index: 9;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px; letter-spacing: .06em; text-transform: uppercase;
  padding: 7px 12px; color: #fff;
  background: repeating-linear-gradient(135deg, rgba(190,40,40,.92) 0 10px, rgba(150,25,25,.92) 10px 20px);
  border-top-left-radius: 8px;
}
</style></head>
<body>
  <div class="badge">SIMULATED UI · 模拟界面 — wallpaper is real, the window around it is not</div>
  <div class="chrome">
    <div class="pane">
      <h1>Workspaces</h1>
      <div class="row on">pilchard</div>
      <div class="row">main</div>
      <div class="row">release/1.4</div>
      <div class="row">docs</div>
    </div>
    <div class="pane term">
      <div><span class="p">~/orca-skins ❯</span> orca-skins install</div>
      <div class="muted">  → open-sea</div>
      <div class="muted">  → macos-sonoma-graphic</div>
      <div class="muted">  → macos-aerial</div>
      <div>✓ installed: local.wallpaper-skins</div>
      <div><span class="p">~/orca-skins ❯</span> █</div>
    </div>
    <div class="pane">
      <h1>Agents</h1>
      <div class="row">claude · working</div>
      <div class="row">codex · done</div>
    </div>
  </div>
</body></html>`
}

async function serve(root, extra) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://preview').pathname)
      if (extra.has(pathname)) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        response.end(extra.get(pathname))
        return
      }
      const target = join(root, pathname.slice(1))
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
  const pluginDir = resolve(arg('plugin', paths.plugin))
  const outDir = resolve(arg('out', join(repoRoot, 'docs/mockups')))
  const surfaceOpacity = Number(arg('opacity', 0.62))
  const only = arg('only', null)
  const manifest = JSON.parse(await readFile(join(pluginDir, 'orca-plugin.json'), 'utf8'))

  const pages = new Map()
  const jobs = []
  for (const entry of manifest.contributes.themes) {
    if (only && !entry.id.includes(only)) continue
    const theme = JSON.parse(await readFile(join(pluginDir, entry.path), 'utf8'))
    const route = `/${entry.id}.html`
    pages.set(route, page(theme, surfaceOpacity))
    jobs.push({ id: entry.id, title: entry.title, route, theme })
  }

  await mkdir(outDir, { recursive: true })
  const { chromium } = await import('playwright')
  const { server, port } = await serve(pluginDir, pages)
  const browser = await chromium.launch({ headless: false, args: ['--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const results = []
    for (const job of jobs) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
      await page.goto(`http://127.0.0.1:${port}${job.route}`, { waitUntil: 'load' })
      const video = job.theme.background.videoPath
      let played = null
      if (video) {
        played = await page.evaluate(async url => {
          const layer = document.createElement('div')
          layer.className = 'theme-background-video'
          const element = document.createElement('video')
          Object.assign(element, { muted: true, loop: true, playsInline: true, preload: 'auto', src: url })
          layer.append(element)
          document.body.prepend(layer)
          await new Promise((resolve, reject) => {
            element.addEventListener('loadeddata', () => { layer.setAttribute('data-ready', ''); resolve() }, { once: true })
            element.addEventListener('error', () => reject(new Error('decode failed')), { once: true })
            setTimeout(() => reject(new Error('timeout')), 20000)
          })
          element.currentTime = Math.min(2, element.duration / 3)
          await element.play().catch(() => {})
          await new Promise(resolve => setTimeout(resolve, 700))
          return { width: element.videoWidth, height: element.videoHeight, duration: element.duration, playing: !element.paused }
        }, video).catch(error => ({ error: error.message }))
      }
      const file = join(outDir, `${job.id}-mockup.png`)
      await page.screenshot({ path: file })
      await page.close()
      results.push({ ...job, file, played })
      const mark = played?.error ? `✗ ${played.error}` : played ? `${played.width}x${played.height} ${played.duration.toFixed(1)}s ${played.playing ? 'playing' : 'paused'}` : 'still only'
      process.stdout.write(`  ${job.title.padEnd(34)} ${mark}\n    ${file}\n`)
    }
    await writeFile(join(outDir, 'index.json'), `${JSON.stringify(results.map(({ id, title, file, played }) => ({ id, title, file, played })), null, 2)}\n`, 'utf8')
  } finally {
    await browser.close().catch(() => {})
    server.close()
  }
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
