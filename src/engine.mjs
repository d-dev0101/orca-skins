// Finding something on this machine that can render a WebGPU page.
//
// Baking a wallpaper from a scene needs a browser with WebGPU. Playwright's
// Chromium is the obvious answer and the worst one: it is a ~400 MB download
// for a button most people press once. So the engines are tried cheapest first
// and the panel says which one it found, because a button whose cost is
// invisible is a button nobody should press.
//
//   1. Orca itself. It is Electron, it already ships a Chromium, and its CLI
//      can drive a page. Nothing to install at all.
//   2. A browser already on this machine — Chrome, Chromium, Edge, Brave,
//      Vivaldi, Arc. Driven directly, no npm package, nothing downloaded.
//   3. Playwright's Chromium, only if it is already in the cache, or as an
//      offer with the size stated.
//
// Every engine is probed by actually asking a page for a WebGPU adapter.
// "It should work" is not a detection result.
import { access, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join } from 'node:path'
import { homedir, platform } from 'node:os'
import { tmpdir } from 'node:os'
import { run } from './media.mjs'

// A page that answers one question and writes the answer where --dump-dom can
// see it: is there a WebGPU adapter, and what is it.
export const PROBE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>probe</title></head>
<body><pre id="out">PENDING</pre>
<script type="module">
const out = document.getElementById('out')
try {
  if (!navigator.gpu) { out.textContent = 'WEBGPU:NO adapter=none reason=no-navigator-gpu' }
  else {
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) { out.textContent = 'WEBGPU:NO adapter=null reason=no-adapter' }
    else {
      const info = adapter.info ?? {}
      const device = await adapter.requestDevice()
      out.textContent = 'WEBGPU:OK adapter=' + (info.vendor || 'unknown') + '/' + (info.architecture || 'unknown') +
        ' device=' + (device ? 'ok' : 'none')
    }
  }
} catch (error) {
  out.textContent = 'WEBGPU:NO adapter=error reason=' + String(error && error.message || error).slice(0, 120)
}
document.title = out.textContent
</script></body></html>`

const BROWSER_CANDIDATES = {
  darwin: [
    { id: 'chrome', name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    { id: 'chrome-beta', name: 'Google Chrome Beta', path: '/Applications/Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta' },
    { id: 'chrome-canary', name: 'Google Chrome Canary', path: '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary' },
    { id: 'chrome-testing', name: 'Chrome for Testing', path: '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' },
    { id: 'chromium', name: 'Chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
    { id: 'edge', name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
    { id: 'brave', name: 'Brave', path: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
    { id: 'vivaldi', name: 'Vivaldi', path: '/Applications/Vivaldi.app/Contents/MacOS/Vivaldi' },
    { id: 'arc', name: 'Arc', path: '/Applications/Arc.app/Contents/MacOS/Arc' },
  ],
  linux: [
    { id: 'chrome', name: 'Google Chrome', path: '/usr/bin/google-chrome' },
    { id: 'chrome-stable', name: 'Google Chrome', path: '/usr/bin/google-chrome-stable' },
    { id: 'chromium', name: 'Chromium', path: '/usr/bin/chromium' },
    { id: 'chromium-browser', name: 'Chromium', path: '/usr/bin/chromium-browser' },
    { id: 'edge', name: 'Microsoft Edge', path: '/usr/bin/microsoft-edge' },
    { id: 'brave', name: 'Brave', path: '/usr/bin/brave-browser' },
  ],
  win32: [
    { id: 'chrome', name: 'Google Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
    { id: 'chrome-x86', name: 'Google Chrome', path: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
    { id: 'edge', name: 'Microsoft Edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
    { id: 'brave', name: 'Brave', path: 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe' },
  ],
}

async function exists(path) {
  try { await access(path, constants.X_OK); return true } catch { return false }
}

/** Chromium's own headless screenshot/dump path: no driver, no npm package. */
export async function probeChromium(binary, { timeoutMs = 45_000 } = {}) {
  const dir = join(tmpdir(), `orca-skins-probe-${process.pid}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  const page = join(dir, 'probe.html')
  await writeFile(page, PROBE_HTML, 'utf8')
  try {
    const { code, stdout, stderr } = await run(binary, [
      '--headless=new',
      '--enable-unsafe-webgpu',
      // Metal on macOS, Vulkan elsewhere; without a backend headless has no GPU.
      ...(platform() === 'darwin' ? ['--use-angle=metal'] : ['--enable-features=Vulkan']),
      '--enable-features=WebGPUService',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${join(dir, 'profile')}`,
      '--virtual-time-budget=15000',
      '--dump-dom',
      `file://${page}`,
    ], { timeout: timeoutMs })
    const text = `${stdout}\n${stderr}`
    const match = /WEBGPU:(OK|NO)([^<\n]*)/.exec(text)
    if (!match) return { webgpu: false, reason: code === 0 ? 'the probe page produced no answer' : `exited ${code}`, raw: text.slice(-400) }
    return { webgpu: match[1] === 'OK', detail: match[2].trim(), raw: null }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Orca's own embedded browser, driven through `orca tab` / `orca eval`.
 * If this works there is nothing to install: having Orca is having a renderer.
 */
export async function probeOrcaBrowser({ orcaBin, timeoutMs = 60_000 } = {}) {
  const dir = join(tmpdir(), `orca-skins-probe-orca-${process.pid}`)
  await mkdir(dir, { recursive: true })
  const page = join(dir, 'probe.html')
  await writeFile(page, PROBE_HTML, 'utf8')
  const bin = orcaBin ?? 'orca'
  try {
    const created = await run(bin, ['tab', 'create', '--url', `file://${page}`, '--json'], { timeout: timeoutMs })
    if (created.code !== 0) return { webgpu: false, reason: `orca tab create failed: ${(created.stderr || created.stdout).trim().slice(0, 200)}` }
    let pageId = null
    try { pageId = JSON.parse(created.stdout)?.result?.browserPageId ?? null } catch { /* text output */ }

    // Give the module a moment, then read what the page decided.
    await new Promise(resolve => setTimeout(resolve, 2500))
    const evaluated = await run(bin, [
      'eval', '--expression', 'document.getElementById("out").textContent',
      ...(pageId ? ['--page', pageId] : []), '--json',
    ], { timeout: timeoutMs })
    const text = `${evaluated.stdout}\n${evaluated.stderr}`
    const match = /WEBGPU:(OK|NO)([^"\\\n]*)/.exec(text)
    if (pageId) await run(bin, ['tab', 'close', '--page', pageId, '--json'], { timeout: 20_000 })
    if (!match) return { webgpu: false, reason: 'the page gave no answer through orca eval', raw: text.slice(-300) }
    return { webgpu: match[1] === 'OK', detail: match[2].trim() }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Playwright's Chromium, but only the copy already on disk. */
export async function findPlaywrightChromium() {
  const roots = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
    process.env.PLAYWRIGHT_BROWSERS_PATH,
  ].filter(Boolean)
  const { readdir } = await import('node:fs/promises')
  for (const root of roots) {
    let entries = []
    try { entries = await readdir(root) } catch { continue }
    const builds = entries.filter(name => /^chromium-\d+$/.test(name)).sort().reverse()
    for (const build of builds) {
      for (const relative of [
        // Playwright's layout is architecture-suffixed on Apple Silicon; the
        // unsuffixed names are the older ones and still appear on Intel.
        // Recent Playwright ships "Google Chrome for Testing.app", older ones
        // "Chromium.app"; both layouts appear in the wild.
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-linux/chrome',
        'chrome-linux-arm64/chrome',
        'chrome-win/chrome.exe',
      ]) {
        const candidate = join(root, build, relative)
        if (await exists(candidate)) return { path: candidate, build }
      }
    }
  }
  return null
}

/**
 * Everything on this machine that could render, cheapest first, each one
 * actually asked whether it has WebGPU.
 */
export async function detectEngines(options = {}) {
  const probe = options.probe !== false
  const results = []

  // 1. Orca itself.
  const { findOrca } = await import('./orca.mjs')
  const orcaBin = await findOrca()
  if (orcaBin) {
    const entry = { id: 'orca', kind: 'orca', name: 'Orca 自己的浏览器 / Orca\'s own browser', path: orcaBin, installSizeMb: 0 }
    if (probe) Object.assign(entry, await probeOrcaBrowser({ orcaBin }).catch(error => ({ webgpu: false, reason: error.message })))
    results.push(entry)
  }

  // 2. Browsers already installed.
  for (const candidate of BROWSER_CANDIDATES[platform()] ?? []) {
    if (!await exists(candidate.path)) continue
    const entry = { ...candidate, kind: 'browser', installSizeMb: 0 }
    const version = await run(candidate.path, ['--version'], { timeout: 15_000 })
    entry.version = version.stdout.trim() || null
    if (probe) Object.assign(entry, await probeChromium(candidate.path).catch(error => ({ webgpu: false, reason: error.message })))
    results.push(entry)
  }

  // 3. Playwright's Chromium, if it is already here.
  const playwright = await findPlaywrightChromium()
  if (playwright) {
    const entry = { id: 'playwright', kind: 'playwright', name: `Playwright Chromium (${playwright.build})`, path: playwright.path, installSizeMb: 0 }
    if (probe) Object.assign(entry, await probeChromium(playwright.path).catch(error => ({ webgpu: false, reason: error.message })))
    results.push(entry)
  } else {
    results.push({
      id: 'playwright-missing',
      kind: 'playwright',
      name: 'Playwright Chromium（未安装 / not installed）',
      path: null,
      webgpu: null,
      installSizeMb: 400,
      reason: '需要下载约 400 MB：npx playwright install chromium / a ~400 MB download',
    })
  }

  return results
}

/** The first engine that can actually render, or null with the reasons why not. */
export async function chooseEngine(options = {}) {
  const engines = options.engines ?? await detectEngines(options)
  const usable = engines.find(engine => engine.webgpu === true)
  return { chosen: usable ?? null, engines }
}
