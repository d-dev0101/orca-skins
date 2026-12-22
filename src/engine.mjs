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
      ...safeChromiumArgs(join(dir, 'profile')),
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
    if (created.code !== 0) {
      const detail = (created.stderr || created.stdout).trim().slice(0, 200)
      return { webgpu: false, reason: `orca tab create failed: ${detail}`, raw: detail || `exited ${created.code}` }
    }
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
 * Preference order, lowest first. An already-installed Chrome/Edge/Brave wins
 * because it drives about three times faster than Orca's own browser (see the
 * README: ~4 minutes versus ~12.2 minutes for the same 864 frames, and the
 * difference is the per-frame CLI round trip, not the rendering). Orca's own
 * browser is the floor: it is always present, so there is always something.
 * Playwright is last because it is the only one that can cost a download.
 */
export const ENGINE_RANK = { browser: 0, orca: 1, playwright: 2 }

/** The kind we would rather be on; anything else counts as having fallen back. */
export const PREFERRED_KIND = 'browser'

/**
 * Flags every Chromium we start must carry, no exceptions.
 *
 * Chromium stores cookies and passwords encrypted with a key it keeps in the
 * OS keychain, and asking for that key makes macOS prompt the person for their
 * login password — "Google Chrome for Testing wants to use your confidential
 * information stored in Chromium Safe Storage". That happened to the owner of
 * this machine, from a probe. Nothing here ever logs in or stores a cookie, so
 * there is no reason to touch the keychain at all: `--password-store=basic`
 * keeps the key in the throwaway profile and `--use-mock-keychain` stops the
 * request from reaching macOS.
 *
 * The profile matters just as much. The preferred engine is the person's own
 * everyday Chrome, and a bake must not read, write, lock or take over their
 * profile, history or logins. A render is stateless, so every launch gets its
 * own empty `--user-data-dir` in a temp folder that is deleted afterwards.
 */
export const KEYCHAIN_SAFE_ARGS = Object.freeze([
  '--password-store=basic',
  '--use-mock-keychain',
])

/** Flags that keep a launch off the keychain and out of any real profile. */
const SAFE_REST = Object.freeze([
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-sync',
  // No "restore pages?" bubble and no crash reporting round trip.
  '--disable-session-crashed-bubble',
  '--disable-breakpad',
])

/**
 * Arguments for a browser we spawn ourselves, profile included.
 *
 * Used for the probe, which runs the binary directly.
 */
export function safeChromiumArgs(userDataDir, extra = []) {
  if (!userDataDir) throw new Error("a disposable --user-data-dir is required; never launch into the user's own profile")
  return [...KEYCHAIN_SAFE_ARGS, `--user-data-dir=${userDataDir}`, ...SAFE_REST, ...extra]
}

/**
 * The same flags without the profile, for playwright-core.
 *
 * It refuses `--user-data-dir` in `launch()` and takes the directory as the
 * first argument of `launchPersistentContext` instead, so the profile is
 * passed there and only the keychain and first-run flags come from here.
 */
export function safeBrowserArgs(extra = []) {
  return [...KEYCHAIN_SAFE_ARGS, ...SAFE_REST, ...extra]
}

/**
 * How long one full bake takes per engine kind: 864 frames, 1920x1080, 24 fps,
 * on an 18-core Apple Silicon Mac.
 *
 * `measured: true` means that number came off this machine. Orca's own browser
 * was timed at 0.85 s/frame with tools/perf, which is where 12.2 comes from.
 * Playwright's Chromium did a real full render in about 4 minutes during the
 * first round of skin work. A local Google Chrome was then timed properly:
 * 297.6 s end to end, of which 60 was a first-time engine detection the panel
 * does not pay, leaving 4.0 minutes for the bake itself (0.235 s/frame).
 */
export const ENGINE_BAKE_MINUTES = {
  browser: { minutes: 4, measured: true },
  orca: { minutes: 12.2, measured: true },
  playwright: { minutes: 4, measured: true },
}

/**
 * Run a probe, and retry it once if it came back inconclusive.
 *
 * This matters because the fallback is silent: a probe that times out under
 * load looks exactly like an engine that cannot render, and the machine would
 * quietly drop from Chrome to Orca's own browser — three times slower, for no
 * stated reason. Observed in practice: Playwright's Chromium probed false once
 * under load and true on both retries moments later.
 *
 * A probe that *answered* WEBGPU:NO is not retried; that is a real answer. Only
 * a probe that produced no answer at all (`raw` set, or it threw) gets a second
 * go, so a genuinely GPU-less machine still costs one probe, not two.
 */
export async function probeReliably(probe) {
  const once = async () => {
    try { return await probe() } catch (error) { return { webgpu: false, reason: error.message, raw: String(error.message) } }
  }
  const first = await once()
  if (first.webgpu === true || !first.raw) return first
  const second = await once()
  return second.webgpu === true ? { ...second, retried: true } : { ...first, retried: true }
}

/**
 * Everything on this machine that could render, in preference order, each one
 * actually asked whether it has WebGPU.
 */
export async function detectEngines(options = {}) {
  const probe = options.probe !== false
  const results = []

  // 1. Orca itself.
  const { findOrca } = await import('./orca.mjs')
  const orcaBin = await findOrca()
  if (orcaBin) {
    // A plain name on purpose: this gets interpolated into sentences that are
    // themselves bilingual, and a name containing " / " turns them into nested
    // slashes nobody can read. "Orca" works in both languages.
    const entry = { id: 'orca', kind: 'orca', name: 'Orca', path: orcaBin, installSizeMb: 0 }
    if (probe) Object.assign(entry, await probeReliably(() => probeOrcaBrowser({ orcaBin })))
    results.push(entry)
  }

  // 2. Browsers already installed.
  for (const candidate of BROWSER_CANDIDATES[platform()] ?? []) {
    if (!await exists(candidate.path)) continue
    const entry = { ...candidate, kind: 'browser', installSizeMb: 0 }
    const version = await run(candidate.path, ['--version'], { timeout: 15_000 })
    entry.version = version.stdout.trim() || null
    if (probe) Object.assign(entry, await probeReliably(() => probeChromium(candidate.path)))
    results.push(entry)
  }

  // 3. Playwright's Chromium, if it is already here.
  const playwright = await findPlaywrightChromium()
  if (playwright) {
    const entry = { id: 'playwright', kind: 'playwright', name: `Playwright Chromium (${playwright.build})`, path: playwright.path, installSizeMb: 0 }
    if (probe) Object.assign(entry, await probeReliably(() => probeChromium(playwright.path)))
    results.push(entry)
  } else {
    results.push({
      id: 'playwright-missing',
      kind: 'playwright',
      name: 'Playwright Chromium (not installed)',
      path: null,
      webgpu: null,
      installSizeMb: 400,
      reason: '需要下载约 400 MB：npx playwright install chromium / a ~400 MB download',
    })
  }

  // Discovery order above is "cheapest to ask"; what callers and the panel show
  // should be the order we would actually pick in, so sort before returning.
  return results.sort((a, b) => (ENGINE_RANK[a.kind] ?? 9) - (ENGINE_RANK[b.kind] ?? 9))
}

/**
 * The engine that will actually be used, or null with the reasons why not.
 *
 * Falling back is silent and total: anything that is missing, or that answered
 * the WebGPU probe with anything other than yes, is simply not a candidate. A
 * machine with no Chrome is not an error, it just lands on Orca's own browser.
 *
 * `prefer` (or ORCA_SKINS_ENGINE) pins one by id or kind. If that one is not
 * usable we still fall back rather than fail, and say so in `overrideIgnored`
 * so the caller can show it instead of silently doing something else.
 */
export async function chooseEngine(options = {}) {
  const engines = options.engines ?? await detectEngines(options)
  const usable = engines
    .filter(engine => engine.webgpu === true)
    .sort((a, b) => (ENGINE_RANK[a.kind] ?? 9) - (ENGINE_RANK[b.kind] ?? 9))

  const prefer = options.prefer ?? process.env.ORCA_SKINS_ENGINE ?? null
  let chosen = usable[0] ?? null
  let overrideIgnored = null
  if (prefer) {
    const wanted = usable.find(engine => engine.id === prefer || engine.kind === prefer)
    if (wanted) chosen = wanted
    else overrideIgnored = prefer
  }

  // Say so when what we landed on is not the first choice. Without this the
  // silent fallback is *too* silent: a machine quietly running three times
  // slower looks identical to one that is not.
  let fellBack = null
  if (chosen && chosen.kind !== PREFERRED_KIND) {
    const better = engines.filter(engine => (ENGINE_RANK[engine.kind] ?? 9) < (ENGINE_RANK[chosen.kind] ?? 9))
    const blocked = better.find(engine => engine.webgpu !== true)
    fellBack = {
      to: chosen.name ?? chosen.id,
      reason: blocked
        ? `${blocked.name ?? blocked.id} 答不出 WebGPU / ${blocked.name ?? blocked.id} could not answer the WebGPU probe`
        : '本机没装 Chrome、Edge 或 Chromium / no Chromium browser is installed here',
    }
  }

  return { chosen, engines, prefer: prefer ?? null, overrideIgnored, fellBack }
}
