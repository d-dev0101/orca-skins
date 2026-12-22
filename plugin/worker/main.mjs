/*
 * The studio worker.
 *
 * Everything the panel cannot do lives here, because a sandboxed panel has no
 * network and cannot start a process: reading the macOS wallpaper folders,
 * fetching Apple's catalogue, running ffmpeg, opening System Settings, and
 * handing the finished plugin folder to `orca plugin install`.
 *
 * The library under ./lib is this repository's own src/, copied in by
 * `orca-skins studio build` — a plugin may only load files inside itself.
 */

const lib = (name) => import(`./lib/${name}.mjs`)

/** Keep a long job's chatter down to something a panel can render. */
function throttle(fn, everyMs) {
  let last = 0
  return (...args) => {
    const now = Date.now()
    if (now - last < everyMs) return
    last = now
    fn(...args)
  }
}

/**
 * Where the panel should load a skin's thumbnail from. A remote entry keeps
 * Apple's own URL — referenced, never fetched to disk. A built-in one points
 * at a file inside this plugin, relative to the panel's own folder.
 */
function previewFor(skin) {
  const remote = skin.source?.thumbnail
  if (typeof remote === 'string' && /^https?:/.test(remote)) return remote
  if (typeof skin.preview === 'string' && /^https?:/.test(skin.preview)) return skin.preview
  if (typeof skin.preview === 'string' && skin.preview) return `../worker/skins/${skin.id}/${skin.preview}`
  if (skin.source?.kind === 'bundled' && skin.source.image) return `../worker/skins/${skin.id}/${skin.source.image}`
  return null
}

async function describeSkins() {
  const { loadSkins, resolveSource } = await lib('skins')
  const skins = await loadSkins()
  const rows = []
  for (const skin of skins) {
    const source = await resolveSource(skin).catch(() => null)
    rows.push({
      id: skin.id,
      name: skin.name.zh === skin.name.en ? skin.name.en : `${skin.name.zh} / ${skin.name.en}`,
      detail: source ? (source.remote ? 'Apple · 远端 remote' : source.kind) : '本机缺素材 / not here',
      available: Boolean(source),
      kind: skin.source?.kind ?? 'bundled',
      // Our own skins carry a poster inside the plugin; Apple's reference
      // Apple's own snapshot URL, which is shown and never downloaded.
      preview: previewFor(skin),
    })
  }
  return rows
}

export default function activate(orca) {
  orca.panels.handle('state', async () => {
    const [{ paths }, profiles, { findFfmpeg }, { findOrca, listPlugins }, { isMac }] = await Promise.all([
      lib('paths'), lib('profiles'), lib('media'), lib('orca'), lib('macos'),
    ])
    const [ffmpeg, orcaBin, state, skins] = await Promise.all([
      findFfmpeg(), findOrca(), profiles.readState(), describeSkins(),
    ])
    const resolved = await profiles.resolveProfile(state.profile ?? 'auto')
    const plugins = orcaBin ? await listPlugins() : []
    const installed = plugins.find(plugin => plugin.pluginKey?.endsWith('.wallpaper-skins')) ?? null
    let themes = 0
    if (installed) {
      try {
        const { readFile } = await import('node:fs/promises')
        const { join } = await import('node:path')
        const manifest = JSON.parse(await readFile(join(paths.plugin, 'orca-plugin.json'), 'utf8'))
        themes = manifest.contributes?.themes?.length ?? 0
      } catch { themes = 0 }
    }
    return {
      ffmpeg: Boolean(ffmpeg),
      orca: Boolean(orcaBin),
      canUseSystemSettings: isMac(),
      platform: process.platform,
      home: paths.home,
      skins,
      installed: installed ? { pluginKey: installed.pluginKey, version: installed.version, themes } : null,
      profile: { chosen: state.profile ?? 'auto', resolved: resolved.id, video: resolved.video },
      machine: {
        cores: resolved.detected.cores,
        memoryGb: resolved.detected.memoryGb,
        appleSilicon: resolved.detected.appleSilicon,
        battery: resolved.detected.battery,
        lowPower: resolved.detected.lowPower,
      },
    }
  })

  orca.panels.handle('aerial.list', async () => {
    const { catalogWithLocal } = await lib('aerial')
    const { loadSkins } = await lib('skins')
    const [catalogue, skins] = await Promise.all([catalogWithLocal(), loadSkins()])
    const added = new Set(skins.map(skin => String(skin.source?.ref ?? '').toUpperCase()).filter(Boolean))
    return {
      fetchedAt: catalogue.fetchedAt,
      offline: catalogue.offline ?? false,
      localCount: catalogue.localCount,
      assets: catalogue.assets.map(asset => ({
        id: asset.id,
        name: asset.name,
        category: asset.category,
        thumbnail: asset.thumbnail,
        availability: asset.availability,
        added: added.has(asset.id),
      })),
    }
  })

  /**
   * Thumbnails, as data: URIs.
   *
   * A panel cannot load `https://…` in an `<img>`: Orca serves panels from an
   * `orca-plugin-frame://` scheme whose session proxies every non-loopback
   * request to a local port, and the frame's CSP allows `img-src data: blob:`.
   * Two independent layers, both deliberate.
   *
   * The worker has no such restriction, so it fetches Apple's own snapshot and
   * passes the bytes inline. Nothing is written to the repository and nothing
   * is redistributed: the image is pulled from Apple's server, on the user's
   * machine, when the user looks at the list — exactly what a browser would do
   * if a browser were allowed to.
   */
  const thumbnails = new Map()
  orca.panels.handle('aerial.thumbnail', async ({ id, url }) => {
    if (thumbnails.has(id)) return { dataUri: thumbnails.get(id) }
    try {
      const { httpGet } = await lib('net')
      let bytes = null
      if (url && /^https:\/\/sylvan\.apple\.com\//.test(url)) {
        bytes = await httpGet(url, { timeoutMs: 20_000 }).catch(() => null)
      }
      if (!bytes) {
        // Apple does not publish a snapshot for every shot id — Grand Canyon,
        // Yosemite, Iceland and Patagonia all 404. When the clip is already on
        // this Mac a frame of the clip itself is a better thumbnail than a grey
        // box, and costs one local decode.
        const local = await localFrame(id)
        if (!local) return { dataUri: null, reason: 'no snapshot published and no local copy' }
        bytes = local
      }
      // These are ~400 KB JPEGs; shrink before they cross the bridge and sit
      // in a panel's memory, and cap how many are kept.
      const { requireFfmpeg, run } = await lib('media')
      const { join } = await import('node:path')
      const { tmpdir } = await import('node:os')
      const { writeFile, readFile, rm } = await import('node:fs/promises')
      const work = join(tmpdir(), `orca-skins-thumb-${id}`)
      const source = `${work}.jpg`
      const small = `${work}.small.jpg`
      await writeFile(source, bytes)
      let out = bytes
      try {
        const ffmpeg = await requireFfmpeg()
        const { code } = await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-vf', 'scale=248:-2', '-q:v', '6', small])
        if (code === 0) out = await readFile(small)
      } catch { /* ffmpeg missing: send the original */ }
      await rm(source, { force: true })
      await rm(small, { force: true })
      const dataUri = `data:image/jpeg;base64,${out.toString('base64')}`
      if (thumbnails.size > 160) thumbnails.clear()
      thumbnails.set(id, dataUri)
      return { dataUri }
    } catch (error) {
      return { dataUri: null, reason: String(error?.message ?? error) }
    }
  })

  orca.panels.handle('aerial.add', async ({ id }) => {
    const { catalogWithLocal, findAsset } = await lib('aerial')
    const catalogue = await catalogWithLocal()
    const asset = await findAsset(id, catalogue.assets)
    if (!asset) throw new Error(`no aerial with id ${id}`)
    return registerAerial(asset)
  })

  orca.panels.handle('aerial.systemDownload', async ({ id }) => {
    const { catalogWithLocal, findAsset, openWallpaperSettings, waitForLocalAsset } = await lib('aerial')
    const catalogue = await catalogWithLocal()
    const asset = await findAsset(id, catalogue.assets)
    if (!asset) throw new Error(`no aerial with id ${id}`)
    if (asset.localPath) { await registerAerial(asset); return { landed: true, path: asset.localPath } }

    const opened = await openWallpaperSettings()
    if (!opened.opened) throw new Error(opened.reason ?? 'could not open System Settings')
    orca.log(`opened Wallpaper settings for ${asset.name.en}`)
    // macOS downloads it; we watch its folder rather than ask the user to come
    // back and press anything.
    const landed = await waitForLocalAsset(asset.id, { timeoutMs: 8 * 60_000 })
    if (!landed) return { landed: false }
    await registerAerial(asset)
    return { landed: true, path: landed.path }
  })

  // Probing launches browsers, so the answer is cached for the worker's life.
  // A save restarts the worker, which is also when it is worth re-checking.
  let engineCache = null
  orca.panels.handle('engine.detect', async ({ refresh } = {}) => {
    if (engineCache && !refresh) return engineCache
    const { detectEngines, chooseEngine, ENGINE_BAKE_MINUTES } = await lib('engine')
    const engines = await detectEngines({ probe: true })
    const { chosen, prefer, overrideIgnored, fellBack } = await chooseEngine({ engines })
    engineCache = {
      prefer: prefer ?? null,
      overrideIgnored: overrideIgnored ?? null,
      fellBack: fellBack ?? null,
      // Answering the WebGPU probe and being able to drive a bake are not the
      // same thing: Orca's own browser does the first and not the second.
      canBake: chosen ? chosen.kind !== 'orca' : false,
      chosen: chosen ? {
        id: chosen.id,
        name: chosen.name,
        kind: chosen.kind,
        detail: chosen.detail ?? null,
        bake: ENGINE_BAKE_MINUTES[chosen.kind] ?? null,
      } : null,
      engines: engines.map(engine => ({
        id: engine.id,
        name: engine.name,
        kind: engine.kind,
        webgpu: engine.webgpu ?? null,
        reason: engine.reason ?? null,
        installSizeMb: engine.installSizeMb ?? 0,
      })),
      checkedAt: new Date().toISOString(),
    }
    return engineCache
  })

  // The live ocean runs in its own panel (Orca's panel frame will not load a
  // nested iframe), so the sliders the user is actually looking at are not in
  // the same document as the Apply button. That panel reports them here.
  let oceanSettings = { sea: '45', time: '55', drift: false }
  orca.panels.handle('ocean.settings', async (next = {}) => {
    if (next.sea !== undefined) oceanSettings.sea = String(next.sea)
    if (next.time !== undefined) oceanSettings.time = String(next.time)
    if (next.drift !== undefined) oceanSettings.drift = next.drift === true
    return oceanSettings
  })

  // The one opacity a plugin can actually set. Orca's own Background Opacity
  // is a separate app setting the plugin API does not reach; this is the
  // theme's own value, which decides how much veil is painted over the
  // wallpaper. See docs/orca-notes.md for what was tried.
  orca.panels.handle('wallpaper.opacity', async ({ value } = {}) => {
    const { readState, writeState } = await lib('profiles')
    if (value === undefined) {
      const state = await readState()
      return { value: state.wallpaperOpacity ?? null, applied: true }
    }
    const number = Math.min(1, Math.max(0, Number(value)))
    if (!Number.isFinite(number)) throw new Error(`not a number: ${value}`)
    await writeState({ wallpaperOpacity: number })
    return { value: number, applied: false }
  })

  // ---- baking -----------------------------------------------------------
  //
  // A bake takes minutes, which is far longer than a panel request should be
  // held open, so `bake.start` returns a job id straight away and the work
  // reports itself through events. The panel stays live the whole time and can
  // cancel.
  let bakeJob = null

  function postBake(event, payload) {
    try { orca.panels.post(event, payload) } catch (error) { orca.log(`bake: could not post ${event}: ${error?.message ?? error}`) }
  }

  orca.panels.handle('bake.status', async () => (bakeJob
    ? { running: true, jobId: bakeJob.id, engine: bakeJob.engine, phase: bakeJob.phase, message: bakeJob.message, fraction: bakeJob.fraction }
    : { running: false }))

  orca.panels.handle('bake.cancel', async ({ jobId } = {}) => {
    if (!bakeJob) return { cancelled: false, reason: 'nothing is baking' }
    if (jobId && jobId !== bakeJob.id) return { cancelled: false, reason: 'that job is not the one running' }
    bakeJob.controller.abort()
    return { cancelled: true, jobId: bakeJob.id }
  })

  orca.panels.handle('bake.start', async (request = {}) => {
    if (bakeJob) throw new Error('a bake is already running; cancel it first')

    const { join, dirname } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const here = dirname(fileURLToPath(import.meta.url))
    // The plugin vendors the ocean engine, so baking needs no checkout of the
    // Open Sea project.
    const siteDir = join(here, '..', 'panel', 'ocean')

    const { resolveBakeEngine } = await lib('bake')
    // Resolved up front so an unbakeable machine fails here, in the response to
    // the click, rather than minutes later in an event.
    const engine = await resolveBakeEngine(null)

    const id = `bake-${Date.now().toString(36)}`
    const controller = new AbortController()
    bakeJob = { id, controller, engine: engine.name, phase: 'starting', message: 'starting', fraction: 0 }

    const settings = {
      sea: String(request.sea ?? oceanSettings.sea),
      time: String(request.time ?? oceanSettings.time),
      drift: (request.drift ?? oceanSettings.drift) === true,
      width: Number(request.width ?? 1920),
      height: Number(request.height ?? 1080),
      fps: Number(request.fps ?? 24),
      seconds: Number(request.seconds ?? 36),
    }

    // Deliberately not awaited: this is the whole point of the job id.
    ;(async () => {
      const started = Date.now()
      try {
        const { bakeOcean } = await lib('bake')
        const { paths } = await lib('paths')
        const { mkdir, writeFile } = await import('node:fs/promises')

        const skinId = 'open-sea-custom'
        const skinDir = join(paths.skins, skinId)
        const assetsDir = join(skinDir, 'assets')
        await mkdir(assetsDir, { recursive: true })

        const result = await bakeOcean({
          ...settings,
          siteDir,
          outDir: assetsDir,
          name: skinId,
          engine,
          signal: controller.signal,
          onProgress: ({ phase, message, fraction }) => {
            if (!bakeJob) return
            bakeJob.phase = phase
            bakeJob.message = message ?? bakeJob.message
            if (typeof fraction === 'number') bakeJob.fraction = fraction
            postBake('bake.progress', { jobId: id, phase, message, fraction })
          },
        })

        postBake('bake.progress', { jobId: id, phase: 'install', message: '注册皮肤 / registering the skin' })
        await writeFile(join(skinDir, 'skin.json'), `${JSON.stringify({
          schemaVersion: 1,
          id: skinId,
          name: { zh: '开放海（自定）', en: 'Open Sea (yours)' },
          description: {
            zh: `在面板里调出来的海，于本机渲染。SEA STATE ${settings.sea}，TIME OF DAY ${settings.time}。`,
            en: `The sea as you set it in the panel, rendered on this machine. SEA STATE ${settings.sea}, TIME OF DAY ${settings.time}.`,
          },
          author: 'you',
          license: 'MIT',
          credit: 'Ocean engine from https://github.com/d-dev0101/open-sea-skin (MIT)',
          bases: ['dark', 'light'],
          background: { opacity: 0.4, size: 'cover', position: 'center' },
          source: { kind: 'bundled', image: `assets/${skinId}.webp`, video: `assets/${skinId}.mp4` },
          bakedAt: new Date().toISOString(),
          bakedWith: { engine: result.engine, ...settings },
        }, null, 2)}\n`, 'utf8')

        // Rebuild and reinstall so the new skin is switchable straight away
        // rather than after the user goes and presses Apply themselves.
        postBake('bake.progress', { jobId: id, phase: 'install', message: '安装主题 / installing the theme' })
        const { buildPlugin } = await lib('build')
        const { readState } = await lib('profiles')
        const { validatePlugin, installPlugin, pluginSystemOn } = await lib('orca')
        const state = await readState()
        const built = await buildPlugin({ profileChoice: state.profile ?? 'auto', onProgress: () => {} })
        await pluginSystemOn()
        const validated = await validatePlugin(built.outDir)
        if (validated.code !== 0) throw new Error(validated.parsed?.error?.message ?? 'plugin validation failed')
        const installed = await installPlugin(built.outDir)
        if (installed.code !== 0) throw new Error(installed.parsed?.error?.message ?? 'install failed')

        postBake('bake.done', {
          jobId: id,
          skinId,
          engine: result.engine,
          video: result.video,
          seconds: result.seconds,
          bytes: result.bytes,
          themes: built.themes.length,
          tookMs: Date.now() - started,
        })
      } catch (error) {
        if (error?.cancelled || controller.signal.aborted) {
          postBake('bake.cancelled', { jobId: id, tookMs: Date.now() - started })
        } else {
          orca.log(`bake failed: ${error?.stack ?? error}`)
          postBake('bake.failed', { jobId: id, message: String(error?.message ?? error), tookMs: Date.now() - started })
        }
      } finally {
        bakeJob = null
      }
    })()

    return { jobId: id, engine: engine.name, settings }
  })

  orca.panels.handle('profile.set', async ({ profile }) => {
    const { writeState } = await lib('profiles')
    if (!['auto', 'full', 'eco', 'still'].includes(profile)) throw new Error(`unknown profile ${profile}`)
    await writeState({ profile })
    return { profile }
  })

  orca.panels.handle('build.apply', async () => {
    const { buildPlugin } = await lib('build')
    const { readState } = await lib('profiles')
    const { validatePlugin, installPlugin, pluginSystemOn } = await lib('orca')
    const cache = await lib('cache')

    const post = throttle((message, fraction) => orca.panels.post('build.progress', { message, fraction }), 250)
    const state = await readState()
    const result = await buildPlugin({
      profileChoice: state.profile ?? 'auto',
      onProgress: message => post(message),
      onEncodeProgress: fraction => post(undefined, fraction),
    })
    if (!result.themes.length) throw new Error('no skin could be built on this machine')

    await cache.sweep()
    await pluginSystemOn()
    const validated = await validatePlugin(result.outDir)
    if (validated.code !== 0) throw new Error(validated.parsed?.error?.message ?? 'plugin validation failed')
    const installed = await installPlugin(result.outDir)
    if (installed.code !== 0) throw new Error(installed.parsed?.error?.message ?? 'install failed')
    return { themes: result.themes.length, profile: result.profile.id, pluginKey: installed.parsed?.result?.pluginKey ?? null }
  })

  /** One frame out of the copy macOS already downloaded, as JPEG bytes. */
  async function localFrame(assetId) {
    const { catalogWithLocal } = await lib('aerial')
    const catalogue = await catalogWithLocal().catch(() => null)
    const asset = catalogue?.assets.find(item => item.id === String(assetId).toUpperCase())
    if (!asset?.localPath) return null
    const { requireFfmpeg, run } = await lib('media')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const { readFile, rm } = await import('node:fs/promises')
    const out = join(tmpdir(), `orca-skins-frame-${assetId}.jpg`)
    try {
      const ffmpeg = await requireFfmpeg()
      const { code } = await run(ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-ss', '20', '-i', asset.localPath,
        '-frames:v', '1', '-vf', 'scale=248:-2', '-q:v', '6', '-update', '1', out,
      ])
      if (code !== 0) return null
      return await readFile(out)
    } catch {
      return null
    } finally {
      await rm(out, { force: true })
    }
  }

  async function registerAerial(asset) {
    const { mkdir, writeFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const { paths } = await lib('paths')
    const { slugify } = await lib('import')
    const id = `aerial-${slugify(asset.name.en)}`
    const dir = join(paths.skins, id)
    await mkdir(dir, { recursive: true })
    const skin = {
      schemaVersion: 1,
      id,
      name: { zh: asset.name.zh, en: asset.name.en },
      description: {
        zh: `Apple Aerial（${asset.category.zh}）。视频留在 Apple 的服务器或 macOS 自己的目录里，只在本机转码。`,
        en: `Apple Aerial (${asset.category.en}). The video stays with Apple or in macOS's own folder and is transcoded locally.`,
      },
      credit: 'Apple Inc. — Aerial wallpaper. Read from Apple or from macOS, never redistributed.',
      bases: ['dark', 'light'],
      background: { opacity: 0.58, size: 'cover', position: 'center' },
      preview: asset.thumbnail ?? null,
      source: { kind: 'remote', registry: 'apple-aerial', ref: asset.id, name: asset.name.en, url: asset.url, thumbnail: asset.thumbnail },
    }
    await writeFile(join(dir, 'skin.json'), `${JSON.stringify(skin, null, 2)}\n`, 'utf8')
    return { id, dir }
  }
}
