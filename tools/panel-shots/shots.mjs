#!/usr/bin/env node
// Render the studio panel headlessly, so the glass can be looked at without
// an unlocked screen.
//
//   node tools/panel-shots/shots.mjs --out docs/mockups
//
// What is real: every byte of the panel — index.html, glass.css, glass.js and
// app.js, straight out of the assembled plugin — drawn by Chromium, over a
// real wallpaper frame, with Orca's own theme variables.
// What is stubbed: the `orca` global, which answers `plugin.request` with data
// captured from the real worker, and the window around the panel. Images are
// therefore named `*-mockup.png` and badged, per docs/mockups/README.md.
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { paths } from '../../src/paths.mjs'
import { studioDir } from '../../src/studio.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
}

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : fallback
}

// Orca's own theme variables, as a frame receives them.
const THEME = {
  dark: {
    '--orca-background': '#06202c', '--orca-foreground': '#dceff5', '--orca-card': '#0b2插',
    '--orca-primary': '#5fd3d6', '--orca-primary-foreground': '#04161f',
  },
  light: {
    '--orca-background': '#eef7fa', '--orca-foreground': '#12303c', '--orca-card': '#ffffff',
    '--orca-primary': '#0e7d86', '--orca-primary-foreground': '#f4fbfd',
  },
}
THEME.dark['--orca-card'] = '#0b2230'

function hostStub(state, aerial) {
  return `
globalThis.orca = {
  locale: 'zh-CN',
  plugin: {
    request: async ({ name }) => {
      if (name === 'state') return { output: ${JSON.stringify(state)} }
      if (name === 'aerial.list') return { output: ${JSON.stringify(aerial)} }
      if (name === 'profile.set') return { output: {} }
      return { output: {} }
    },
    on: () => () => {},
  },
  on: () => () => {},
  storage: { get: async () => null, set: async () => {} },
  settings: { get: async () => ({}), set: async () => {} },
}
`
}

async function serve(root, extra) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://panel').pathname)
      if (extra.has(pathname)) {
        const { body, type } = extra.get(pathname)
        response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
        response.end(body)
        return
      }
      const target = join(root, pathname.replace(/^\/+/, ''))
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

function page({ base, glass, wallpaper, themeVars, badge }) {
  const vars = Object.entries(themeVars).map(([key, value]) => `${key}: ${value};`).join(' ')
  return `<!DOCTYPE html>
<html lang="zh" class="${base}" data-glass="${glass}">
<head><meta charset="utf-8" />
<style>
  :root { ${vars} --orca-font-sans: -apple-system, system-ui, sans-serif; --orca-font-mono: ui-monospace, Menlo, monospace; }
  html, body { margin: 0; height: 100%; }
  /* The wallpaper behind the sidebar, exactly as Orca paints it. */
  body { background: url("${wallpaper}") center / cover no-repeat, var(--orca-background); }
  #panel { position: fixed; top: 0; right: 0; bottom: 0; width: 340px; overflow-y: auto; }
  #panel iframe { width: 100%; height: 100%; border: 0; display: block; }
  .badge {
    position: fixed; left: 0; bottom: 0; z-index: 9;
    font: 11px/1 ui-monospace, Menlo, monospace; letter-spacing: .06em; text-transform: uppercase;
    padding: 7px 12px; color: #fff; border-top-right-radius: 8px;
    background: repeating-linear-gradient(135deg, rgba(190,40,40,.92) 0 10px, rgba(150,25,25,.92) 10px 20px);
  }
</style></head>
<body>
  <div class="badge">${badge}</div>
  <div id="panel"><iframe src="/panel/index.${base}.html" title="panel"></iframe></div>
</body></html>`
}

async function main() {
  const outDir = resolve(arg('out', join(repoRoot, 'docs/mockups')))
  const studio = resolve(arg('studio', studioDir()))
  await mkdir(outDir, { recursive: true })

  // Captured from the real worker so the panel renders real content.
  const state = JSON.parse(await readFile(join(repoRoot, 'tools/panel-shots/state.json'), 'utf8'))
  const aerial = JSON.parse(await readFile(join(repoRoot, 'tools/panel-shots/aerial.json'), 'utf8'))

  const stub = hostStub(state, aerial)
  const rawPanel = await readFile(join(studio, 'panel/index.html'), 'utf8')
  // Orca injects its theme variables and a light/dark class into the frame
  // itself, not into whatever embeds it. The stub has to do the same or the
  // panel renders its dark palette over a light theme.
  const panelFor = (base) => rawPanel
    .replace('</head>', `<style>:root { ${Object.entries(THEME[base]).map(([k, v]) => `${k}: ${v};`).join(' ')} ` +
      `--orca-font-sans: -apple-system, system-ui, sans-serif; --orca-font-mono: ui-monospace, Menlo, monospace; }</style>\n` +
      `<script>document.documentElement.classList.add(${JSON.stringify(base)})</script></head>`)
    .replace('<script type="module" src="./app.js"></script>', `<script>${stub}</script>\n  <script type="module" src="./app.js"></script>`)

  const extra = new Map([
    ['/panel/index.dark.html', { body: panelFor('dark'), type: 'text/html; charset=utf-8' }],
    ['/panel/index.light.html', { body: panelFor('light'), type: 'text/html; charset=utf-8' }],
  ])
  const { server, port } = await serve(studio, extra)

  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: false, args: ['--hide-scrollbars', '--enable-unsafe-webgpu'] })
  const made = []
  try {
    const wallpapers = {
      dark: `/worker/skins/open-sea/assets/open-sea.webp`,
      light: `/worker/skins/macos-sonoma-graphic/preview.svg`,
    }
    const shots = [
      { name: 'panel-dark-full', base: 'dark', glass: 'full', wallpaper: wallpapers.dark },
      { name: 'panel-light-full', base: 'light', glass: 'full', wallpaper: wallpapers.light },
      { name: 'panel-dark-plain', base: 'dark', glass: 'plain', wallpaper: wallpapers.dark },
      { name: 'panel-dark-hover', base: 'dark', glass: 'full', wallpaper: wallpapers.dark, hover: true },
      { name: 'panel-dark-busy', base: 'dark', glass: 'full', wallpaper: wallpapers.dark, busy: true },
    ]
    for (const shot of shots) {
      const route = `/shot-${shot.name}.html`
      extra.set(route, {
        body: page({
          base: shot.base,
          glass: shot.glass,
          wallpaper: shot.wallpaper,
          themeVars: THEME[shot.base],
          badge: `panel is real code · host stubbed · 面板为真实代码，宿主为桩`,
        }),
        type: 'text/html; charset=utf-8',
      })
      const tab = await browser.newPage({ viewport: { width: 1180, height: 860 }, deviceScaleFactor: 2 })
      await tab.goto(`http://127.0.0.1:${port}${route}`, { waitUntil: 'load' })
      const frame = tab.frameLocator('#panel iframe')
      if (shot.glass === 'plain') {
        await tab.waitForTimeout(600)
        await frame.locator('body').evaluate(node => { node.ownerDocument.documentElement.dataset.glass = 'plain' }).catch(() => {})
      }
      await frame.locator('.rows .row').first().waitFor({ timeout: 25_000 }).catch(() => {})
      await tab.waitForTimeout(2200)
      if (shot.hover) {
        await frame.locator('#aerials .row').first().hover().catch(() => {})
        await tab.waitForTimeout(420)
      }
      if (shot.busy) {
        await frame.locator('#progress').evaluate(node => { node.hidden = false; node.querySelector('i').style.width = '46%' }).catch(() => {})
        await frame.locator('#note').evaluate(node => { node.textContent = '转码并安装中… / transcoding and installing…' }).catch(() => {})
        await tab.waitForTimeout(500)
      }
      const file = join(outDir, `${shot.name}-mockup.png`)
      await tab.screenshot({ path: file })
      await tab.close()
      made.push(file)
      process.stdout.write(`  ${file}\n`)
    }
    await writeFile(join(outDir, 'panel-shots.json'), `${JSON.stringify({ madeAt: new Date().toISOString(), shots: made }, null, 2)}\n`, 'utf8')
  } finally {
    await browser.close().catch(() => {})
    server.close()
  }
}

main().catch(error => {
  process.stderr.write(`✗ ${error?.message ?? error}\n`)
  process.exitCode = 1
})
