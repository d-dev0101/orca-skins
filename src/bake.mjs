// Bake the Open Sea ocean into a looping wallpaper clip.
//
// This is the library behind both the maintainer CLI (tools/ocean/render.mjs)
// and the panel's "Apply as wallpaper" button, so the two cannot drift apart.
//
// Two things here are not obvious and were found by testing, not by reading:
//
//  1. WebGPU needs a secure context, and `about:blank` is not one. A page
//     driven straight after newPage() reports no `navigator.gpu` at all, which
//     reads exactly like "this machine cannot render". Serving the engine over
//     http://127.0.0.1 (a trustworthy origin) makes it available. Headless and
//     headful both work once the page is real.
//  2. The engine is driven on a virtual clock, so every captured frame is
//     exactly one simulation step from the last. Without that, frame timing
//     follows whatever the renderer managed in wall-clock time and the loop
//     will not close.
import { createServer } from 'node:http'
import { mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { run } from './media.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
}

export const PAGE = `<!DOCTYPE html>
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

/**
 * Which binary playwright-core should launch.
 *
 * This must never be left to playwright-core itself. With no executablePath it
 * looks for its own bundled Chromium and, not finding one, prints "Please run
 * npx playwright install" — the exact 400 MB download this project promises
 * nobody needs. So an engine is always resolved first, and if none can be
 * driven we say why in our own words instead of handing the user that banner.
 *
 * Orca's own browser is a real engine for *detection* — it answers the WebGPU
 * probe through `orca eval` — but it is an Electron app already running, not a
 * Chromium binary this can launch, so it cannot drive a bake. That is a real
 * gap rather than a reason to let the banner through: see the README.
 */
export async function resolveBakeEngine(engine, { engines = null } = {}) {
  if (typeof engine === 'string' && engine) return { path: engine, name: engine }
  let chosen = engine
  if (!chosen) {
    const { chooseEngine } = await import('./engine.mjs')
    chosen = (await chooseEngine(engines ? { engines } : {})).chosen
  }
  if (!chosen) {
    throw new Error('no render engine on this machine can do WebGPU, so there is nothing to bake with')
  }
  if (chosen.kind === 'orca') {
    throw new Error(
      "the only engine here is Orca's own browser, which can answer the WebGPU probe but cannot be "
      + 'launched as a Chromium binary to bake with. Install Chrome, Edge or Chromium, or point '
      + 'ORCA_SKINS_ENGINE at a Chromium binary.',
    )
  }
  if (!chosen.path) throw new Error(`engine ${chosen.name ?? chosen.id} has no binary to launch`)
  return { path: chosen.path, name: chosen.name ?? chosen.id }
}

/**
 * Get playwright-core, from wherever this copy of the code is running.
 *
 * Two contexts need it and they resolve modules differently. In the repository
 * a bare import works. Inside the installed studio plugin it cannot: an Orca
 * plugin may only load files inside itself, and there is no node_modules in
 * there — so `orca-skins studio build` copies the package into the bundle and
 * this imports it by file URL.
 *
 * playwright-core is the driver only. It carries no browser and downloads
 * none; the binary it drives is one already on the machine, chosen by
 * src/engine.mjs. That is the whole reason it is this package and not
 * `playwright`, whose install does fetch browsers.
 */
export async function loadChromium() {
  const attempts = []

  const fromPath = async (base) => {
    const { pathToFileURL } = await import('node:url')
    const entry = base.endsWith('.mjs') || base.endsWith('.js') ? base : join(base, 'index.mjs')
    return (await import(pathToFileURL(entry).href)).chromium
  }

  const override = process.env.ORCA_SKINS_PLAYWRIGHT_CORE
  if (override) {
    try { return await fromPath(override) } catch (error) { attempts.push(`ORCA_SKINS_PLAYWRIGHT_CORE=${override}: ${error.message}`) }
  }

  // Bundled beside the worker's copied library: worker/lib/ -> worker/vendor/.
  try {
    const bundled = new URL('../vendor/playwright-core/index.mjs', import.meta.url)
    return (await import(bundled.href)).chromium
  } catch (error) { attempts.push(`bundled copy: ${error.message}`) }

  try { return (await import('playwright-core')).chromium } catch (error) { attempts.push(`node_modules: ${error.message}`) }

  throw new Error(
    'could not load playwright-core, the render driver. Run `npm install` in the project, '
    + 'or set ORCA_SKINS_PLAYWRIGHT_CORE to its folder. It downloads no browsers. Tried: '
    + attempts.join(' | '),
  )
}

/**
 * The page URL for one set of settings.
 *
 * Its own function so the thing that was once wrong can be asserted cheaply:
 * the engine reads its settings from `location.search`, so they must be on the
 * page URL. Passing them only on the ocean.js module URL is silently ignored —
 * every render comes out at the defaults, and nothing anywhere reports it.
 */
export function renderPageUrl(port, { sea, time } = {}) {
  const query = new URLSearchParams({ skin: '1', sea: String(sea), t: String(time), auto: '0' })
  return `http://127.0.0.1:${port}/render.html?${query}`
}

/** Thrown when the caller aborts; separated so callers can tell it apart from a failure. */
export class BakeCancelled extends Error {
  constructor() { super('bake cancelled') ; this.name = 'BakeCancelled' ; this.cancelled = true }
}

export async function serveDirectory(root) {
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
  await new Promise(resolve_ => server.listen(0, '127.0.0.1', resolve_))
  return { server, port: server.address().port }
}

/**
 * Render the ocean and encode a seamless loop.
 *
 * `siteDir` is a copy of the Open Sea runtime (ocean.js, styles.css, vendor/).
 * The plugin vendors one, so a bake needs no checkout of the source project.
 *
 * `executablePath` is whichever browser engine detection picked. Leave it unset
 * to use whatever playwright-core would launch on its own.
 *
 * `onProgress({ phase, message, fraction })` is called as it goes; `fraction`
 * is only meaningful during capture and encode.
 */
export async function bakeOcean(options = {}) {
  const {
    siteDir,
    outDir,
    sea = '45',
    time = '55',
    drift = false,
    width = 1920,
    height = 1080,
    fps = 24,
    seconds = 14,
    warmup = 90,
    executablePath = null,
    headless = true,
    name = 'open-sea',
    onProgress = () => {},
    signal = null,
    keepFrames = null,
  } = options

  const stop = () => { if (signal?.aborted) throw new BakeCancelled() }
  const say = (phase, message, fraction) => { try { onProgress({ phase, message, fraction }) } catch { /* reporting must never break a bake */ } }

  await stat(join(siteDir, 'ocean.js')).catch(() => {
    throw new Error(`Open Sea runtime not found at ${siteDir}`)
  })

  stop()
  const work = join(tmpdir(), `orca-skins-bake-${Date.now()}`)
  const frames = join(work, 'frames')
  await mkdir(frames, { recursive: true })
  say('prepare', 'copying the engine')
  await run('cp', ['-R', `${siteDir}/`, `${work}/site`])

  if (!drift) {
    // One substitution in our temp copy; the engine's own file is untouched.
    const oceanPath = join(work, 'site', 'ocean.js')
    const ocean = await readFile(oceanPath, 'utf8')
    const stilled = ocean.replace('controls.autoRotate = !REDUCED_MOTION;', 'controls.autoRotate = false;')
    if (stilled === ocean) throw new Error('could not find the autoRotate line to still the camera; check the engine version')
    await writeFile(oceanPath, stilled, 'utf8')
  }
  await writeFile(join(work, 'site', 'render.html'), PAGE.replace('__SEA__', String(sea)).replace('__TIME__', String(time)), 'utf8')

  const chromium = await loadChromium()
  const { server, port } = await serveDirectory(join(work, 'site'))
  let browser = null
  try {
    stop()
    say('launch', 'choosing a render engine')
    const engine = await resolveBakeEngine(executablePath ?? options.engine ?? null)
    say('launch', `starting ${engine.name}`)
    // Its own empty profile, deleted with the rest of `work` in the finally
    // below. The preferred engine is the person's everyday Chrome, so this
    // must never touch their profile — and never ask macOS for the keychain
    // key, which prompts them for their login password.
    const { safeBrowserArgs } = await import('./engine.mjs')
    const profileDir = join(work, 'chrome-profile')
    await mkdir(profileDir, { recursive: true })
    // launchPersistentContext, not launch: playwright-core refuses a
    // --user-data-dir argument and takes the directory here instead. It sits
    // inside `work`, which the finally below deletes.
    browser = await chromium.launchPersistentContext(profileDir, {
      executablePath: engine.path,
      headless,
      viewport: { width, height },
      deviceScaleFactor: 1,
      args: safeBrowserArgs([
        '--enable-unsafe-webgpu',
        '--use-angle=metal',
        '--enable-features=WebGPUService',
        '--hide-scrollbars',
      ]),
    })
    const page = browser.pages()[0] ?? await browser.newPage()
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    // Two things about this URL, both load-bearing.
    //
    // Not about:blank: see the note at the top of this file.
    //
    // And the settings go in the *page's* query string, not just the module's.
    // The engine reads them with `new URLSearchParams(location.search)`, so
    // parameters passed only on the ocean.js URL are silently ignored and every
    // render comes out at the defaults. That is what used to happen here: SEA
    // STATE and TIME OF DAY were accepted, written into the manifest, and had
    // no effect on a single pixel.
    await page.goto(renderPageUrl(port, { sea, time }), { waitUntil: 'load' })
    await page.locator('canvas').waitFor({ state: 'attached', timeout: 60_000 }).catch(() => {
      throw new Error(pageErrors.length
        ? `the engine never produced a canvas: ${pageErrors[0]}`
        : 'the engine never produced a canvas within 60s')
    })

    const step = 1000 / 60
    say('warmup', 'settling the simulation')
    for (let i = 0; i < warmup; i += 1) {
      stop()
      await page.evaluate(ms => globalThis.__advance(ms), step)
    }
    await page.waitForTimeout(600)

    const total = Math.round(seconds * fps)
    const stepsPerFrame = Math.max(1, Math.round(60 / fps))
    for (let index = 0; index < total; index += 1) {
      stop()
      for (let s = 0; s < stepsPerFrame; s += 1) await page.evaluate(ms => globalThis.__advance(ms), step)
      await page.screenshot({ path: join(frames, `f-${String(index).padStart(5, '0')}.png`), animations: 'disabled' })
      if (index % 8 === 0 || index === total - 1) {
        say('capture', `rendering frame ${index + 1} of ${total}`, (index + 1) / total)
      }
    }

    stop()
    say('encode', 'encoding', 0)
    await mkdir(outDir, { recursive: true })
    const master = join(work, 'master.mp4')
    const encode = await run(process.env.ORCA_SKINS_FFMPEG ?? 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-framerate', String(fps), '-i', join(frames, 'f-%05d.png'),
      '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', master,
    ])
    if (encode.code !== 0) throw new Error(`master encode failed: ${encode.stderr}`)

    stop()
    say('encode', 'making the loop seamless', 0.5)
    const { loopFromVideo, makePoster } = await import('./media.mjs')
    const loop = join(outDir, `${name}.mp4`)
    const result = await loopFromVideo(master, loop, {
      seconds: Math.max(8, seconds - 2),
      profile: { width, height, fps, seconds, budgetBytes: 7 * 1024 * 1024, preset: 'slow' },
    })
    const poster = join(outDir, `${name}.webp`)
    await makePoster(loop, poster, { seconds: 1 })

    if (keepFrames) {
      await mkdir(resolve(keepFrames), { recursive: true })
      await run('cp', ['-R', `${frames}/.`, resolve(keepFrames)])
    }

    say('done', 'done', 1)
    return {
      engine: engine.name,
      video: loop,
      poster,
      frames: total,
      width: result.width,
      height: result.height,
      seconds: result.seconds,
      bytes: result.bytes,
      start: result.start,
      fade: result.fade,
      pageErrors,
    }
  } finally {
    await browser?.close().catch(() => {})
    server.close()
    await rm(work, { recursive: true, force: true })
  }
}
