/*
 * The panel.
 *
 * It owns no logic that needs a machine: everything that touches the file
 * system, ffmpeg, Apple's CDN or the Orca CLI happens in the worker, because a
 * sandboxed panel has no network and cannot start a process. The panel asks
 * (`orca.plugin.request`) and listens (`orca.plugin.on`).
 */
import { createSheen } from './glass.js'

const $ = (id) => document.getElementById(id)
const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const PROFILE_LABELS = {
  full: { zh: '全效', en: 'Full' },
  eco: { zh: '省电', en: 'Eco' },
  still: { zh: '静帧', en: 'Still' },
  auto: { zh: '自动', en: 'Auto' },
}

const state = {
  machine: null,
  skins: [],
  aerials: [],
  aerialMeta: null,
  category: 'all',
  busy: false,
}

let sheen = null

function plain() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return reduced || state.machine?.profile?.resolved !== 'full'
}

function applyGlassMode() {
  const mode = plain() ? 'plain' : 'full'
  document.documentElement.dataset.glass = mode
  sheen?.setPlain(mode === 'plain')
  // Motes only when nothing else is moving: a still wallpaper is the one case
  // where a few drifting points are not competing with anything.
  sheen?.setMotes(mode === 'full' && state.machine?.profile?.resolved === 'still')
}

function setBusy(on, message) {
  state.busy = on
  $('apply').disabled = on
  $('refresh').disabled = on
  $('progress').hidden = !on
  if (message !== undefined) $('note').textContent = message
  if (!on) $('progress').querySelector('i').style.width = '0%'
}

function setProgress(fraction) {
  $('progress').hidden = false
  $('progress').querySelector('i').style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`
}

async function ask(name, input) {
  // The frame bridge is positional and resolves with the handler's own return
  // value: `request(name, input?, options?)`. Passing an options object as the
  // first argument fails validation on `name`, which is how this was caught —
  // the panel rendered with "could not read state" and a red validation error.
  return orca.plugin.request(name, input ?? {}, { timeoutMs: 15 * 60_000 })
}

/* ---- rendering --------------------------------------------------------- */

function skinRow(skin) {
  const row = el('div', 'row')
  const thumb = skin.preview
    ? Object.assign(el('img', 'thumb'), { src: skin.preview, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' })
    : el('div', 'thumb placeholder', skin.kind === 'remote' ? 'remote' : 'local')
  // A thumbnail that will not load must not leave a hole in the row.
  if (thumb.tagName === 'IMG') {
    thumb.addEventListener('error', () => thumb.replaceWith(el('div', 'thumb placeholder', skin.name.slice(0, 10))), { once: true })
  }
  const name = el('div', 'name')
  name.append(el('b', null, skin.name), el('span', null, skin.detail))
  const tag = el('span', `tag${skin.available ? ' on' : ''}`, skin.available ? '可用 ready' : '缺素材 missing')
  row.append(thumb, name, tag)
  return row
}

// A panel may only show `data:` images, so a thumbnail is asked for lazily and
// swapped in when the worker has it. Until then the row shows its placeholder,
// which is also what it keeps if the fetch fails.
const thumbCache = new Map()
const thumbQueue = []
let thumbRunning = 0
const thumbWatcher = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      observer.unobserve(entry.target)
      const asset = pendingThumbs.get(entry.target)
      if (asset) { pendingThumbs.delete(entry.target); thumbQueue.push([asset, entry.target]); pumpThumbs() }
    }
  }, { rootMargin: '200px' })
  : null
const pendingThumbs = new WeakMap()

function requestThumb(asset, node) {
  if (!asset.thumbnail) return
  const cached = thumbCache.get(asset.id)
  if (cached) { node.replaceWith(makeThumb(cached, asset)); return }
  if (thumbWatcher) {
    // Fetched when it scrolls into view, not when the list is built.
    pendingThumbs.set(node, asset)
    thumbWatcher.observe(node)
    return
  }
  thumbQueue.push([asset, node])
  pumpThumbs()
}
function makeThumb(dataUri, asset) {
  const image = Object.assign(el('img', 'thumb'), { src: dataUri, alt: '', decoding: 'async' })
  image.addEventListener('error', () => image.replaceWith(el('div', 'thumb placeholder', asset.category.en)), { once: true })
  return image
}
function pumpThumbs() {
  // Two at a time: the worker is fetching over the network and the list can be
  // a hundred rows long.
  while (thumbRunning < 2 && thumbQueue.length) {
    const [asset, node] = thumbQueue.shift()
    thumbRunning += 1
    ask('aerial.thumbnail', { id: asset.id, url: asset.thumbnail })
      .then(answer => {
        if (!answer?.dataUri) return
        thumbCache.set(asset.id, answer.dataUri)
        if (node.isConnected) node.replaceWith(makeThumb(answer.dataUri, asset))
      })
      .catch(() => {})
      .finally(() => { thumbRunning -= 1; pumpThumbs() })
  }
}

function aerialRow(asset) {
  const row = el('div', 'row')
  const cached = thumbCache.get(asset.id)
  const thumb = cached
    ? makeThumb(cached, asset)
    : el('div', 'thumb placeholder', asset.category.en)
  if (!cached) requestThumb(asset, thumb)

  const name = el('div', 'name')
  name.append(el('b', null, asset.name.en), el('span', null, `${asset.category.zh} / ${asset.category.en}`))

  const action = el('button', 'btn small')
  if (asset.added) {
    action.textContent = '已加入 / added'
    action.disabled = true
  } else if (asset.availability === 'local') {
    action.textContent = '加入 / Add'
    action.addEventListener('click', () => addAerial(asset, action))
  } else if (state.machine?.canUseSystemSettings) {
    action.textContent = '去下载 / Get'
    action.title = '在「系统设置 → 壁纸」里选中它，macOS 会自己下载 / Pick it in System Settings → Wallpaper and macOS downloads it'
    action.addEventListener('click', () => getViaSystemSettings(asset, action))
  } else {
    action.textContent = '加入 / Add'
    action.title = '构建时从 Apple 流式转码 / streamed from Apple at build time'
    action.addEventListener('click', () => addAerial(asset, action))
  }

  row.append(thumb, name, action)
  return row
}

function render() {
  const machine = state.machine
  if (machine) {
    const profile = PROFILE_LABELS[machine.profile.resolved] ?? PROFILE_LABELS.full
    $('headline').textContent = machine.installed
      ? `已安装 ${machine.installed.themes} 套主题 · ${profile.zh} / ${machine.installed.themes} themes installed · ${profile.en}`
      : '还没装进 Orca / not installed in Orca yet'
    $('note').textContent = machine.ffmpeg
      ? ''
      : '找不到 ffmpeg，无法转码。先 brew install ffmpeg。/ ffmpeg not found; install it first.'
    $('note').className = machine.ffmpeg ? 'note' : 'note warn'
  }

  const skins = $('skins')
  skins.replaceChildren(...state.skins.map(skinRow))
  $('skin-count').textContent = `${state.skins.length}`

  const aerials = $('aerials')
  const filtered = state.category === 'all'
    ? state.aerials
    : state.aerials.filter(asset => asset.category.en === state.category)
  // What this Mac already has goes first. Those are the ones that cost nothing
  // to use, and the list only renders the first two dozen rows: sorted by
  // category alone they fell off the end, so the panel showed 24 "Get" buttons
  // and none of the 17 that were ready. Caught looking at the real panel.
  const ready = filtered.filter(asset => asset.availability === 'local')
  const rest = filtered.filter(asset => asset.availability !== 'local')
  const shown = [...ready, ...rest].slice(0, 24)
  aerials.replaceChildren(...shown.map(aerialRow))
  $('aerial-ready').textContent = ready.length
    ? `本机已有 ${ready.length} 个，排在最前 / ${ready.length} already on this Mac, listed first`
    : ''
  $('aerial-more').textContent = filtered.length > shown.length
    ? `还有 ${filtered.length - shown.length} 个，用 orca-skins aerial 看全部 / ${filtered.length - shown.length} more; see them all with \`orca-skins aerial\``
    : ''
  $('aerial-count').textContent = state.aerialMeta ? `${state.aerialMeta.localCount} / ${state.aerials.length}` : '…'
  $('aerial-note').textContent = state.aerialMeta?.offline
    ? '取不到 Apple 清单，显示的是本地缓存。/ Offline: showing the cached catalogue.'
    : state.machine?.canUseSystemSettings
      ? '本机已有的直接可用；没有的交给「系统设置 → 壁纸」去下载。/ What this Mac already has is ready to use; the rest is downloaded by System Settings.'
      : '这台机器没有 macOS 的壁纸机制，素材在构建时从 Apple 流式转码。/ No macOS wallpaper service here, so clips are streamed from Apple at build time.'

  applyGlassMode()
}

function renderFilters() {
  const categories = ['all', ...new Set(state.aerials.map(asset => asset.category.en))]
  const group = $('aerial-filter')
  group.replaceChildren(...categories.map(category => {
    const button = el('button', null, category === 'all' ? '全部 All' : category)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(state.category === category))
    button.addEventListener('click', () => { state.category = category; renderFilters(); render() })
    return button
  }))
}

function renderProfiles() {
  const group = $('profiles')
  const chosen = state.machine?.profile?.chosen ?? 'auto'
  group.replaceChildren(...['auto', 'full', 'eco', 'still'].map(id => {
    const label = PROFILE_LABELS[id]
    const button = el('button', null, `${label.zh} ${label.en}`)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(chosen === id))
    button.addEventListener('click', async () => {
      await ask('profile.set', { profile: id })
      await load()
    })
    return button
  }))
  const machine = state.machine
  $('profile-note').textContent = machine
    ? `这台机器：${machine.machine.cores} 核 · ${machine.machine.memoryGb} GB${machine.machine.appleSilicon ? ' · Apple Silicon' : ''}${machine.machine.battery ? ' · 电池' : ''}${machine.machine.lowPower ? ' · 低电量' : ''}。` +
      `档位决定编码出来的分辨率和帧率；改完要重新应用。/ The profile decides what gets encoded; apply again after changing it.`
    : ''
}

/* ---- actions ----------------------------------------------------------- */

async function addAerial(asset, button) {
  button.disabled = true
  button.textContent = '加入中…'
  try {
    await ask('aerial.add', { id: asset.id })
    asset.added = true
    await load()
  } catch (error) {
    button.disabled = false
    button.textContent = '重试 / Retry'
    $('note').textContent = String(error?.message ?? error)
    $('note').className = 'note warn'
  }
}

async function getViaSystemSettings(asset, button) {
  button.disabled = true
  button.textContent = '系统设置中…'
  $('note').className = 'note'
  $('note').textContent = `已打开「系统设置 → 壁纸」。选中 ${asset.name.en}，下载完这里会自动发现。/ Opened System Settings → Wallpaper. Pick ${asset.name.en}; it is picked up here when it lands.`
  try {
    const answer = await ask('aerial.systemDownload', { id: asset.id })
    if (answer.landed) {
      asset.availability = 'local'
      asset.added = true
      await load()
    } else {
      button.disabled = false
      button.textContent = '去下载 / Get'
      $('note').textContent = '还没等到下载完成。下好以后点「刷新」。/ Not downloaded yet. Press Refresh once it finishes.'
    }
  } catch (error) {
    button.disabled = false
    button.textContent = '去下载 / Get'
    $('note').textContent = String(error?.message ?? error)
    $('note').className = 'note warn'
  }
}

async function apply() {
  setBusy(true, '转码并安装中… / transcoding and installing…')
  try {
    const answer = await ask('build.apply', {})
    setBusy(false, `✓ 装好了 ${answer.themes} 套主题。到 设置 → 外观 → 主题 里选，并把 Background Opacity 调到 1 以下。` +
      ` / ${answer.themes} themes installed. Pick one in Settings → Appearance and set Background Opacity below 1.`)
    await load()
  } catch (error) {
    setBusy(false, String(error?.message ?? error))
    $('note').className = 'note warn'
  }
}

/**
 * Baking a wallpaper from the live scene needs a browser with WebGPU. Say which
 * one will be used before anything is pressed: a button whose cost is invisible
 * is a button nobody should press.
 */
async function loadEngine() {
  const note = $('engine-note')
  const button = $('rebake')
  try {
    const answer = await ask('engine.detect', {})
    state.engine = answer
    if (answer.chosen && !answer.canBake) {
      // It can render a probe but cannot be launched to bake with. Saying so
      // beats a button that looks live and then fails minutes in.
      button.disabled = true
      note.className = 'note warn'
      note.textContent = `只探测到 ${answer.chosen.name}，它能跑 WebGPU 但不能用来烘焙。`
        + '装一个 Chrome、Edge 或 Chromium 即可（都不用下 400 MB 的 Playwright）'
        + ` / ${answer.chosen.name} can run WebGPU but cannot be driven to bake; install Chrome, Edge or Chromium`
    } else if (answer.chosen) {
      button.disabled = false
      note.className = 'note'
      // The name here is whatever detection actually picked, never a fixed
      // string: on a machine with Chrome this says Chrome, on one without it
      // says Orca's own browser, and the user sees which before they commit.
      const bake = answer.chosen.bake
      const cost = bake ? `，一次重渲约 ${bake.minutes} 分钟${bake.measured ? '' : '（估计）'}` : ''
      note.textContent = `将使用：${answer.chosen.name}（已在本机，无需下载）${cost}`
        + ` / will use ${answer.chosen.name}, already here`
      if (answer.fellBack) {
        // Not the first choice, and the user should be able to see that rather
        // than just wonder why a bake takes three times as long.
        note.className = 'note warn'
        note.textContent = `没用上首选引擎，改用 ${answer.fellBack.to}${cost}。原因：${answer.fellBack.reason}`
      }
      if (answer.overrideIgnored) {
        note.className = 'note warn'
        note.textContent = `指定的 ${answer.overrideIgnored} 不可用，已回落到 ${answer.chosen.name}${cost}`
          + ` / ${answer.overrideIgnored} is not usable here, fell back to ${answer.chosen.name}`
      }
    } else {
      button.disabled = true
      note.className = 'note warn'
      const offer = answer.engines.find(engine => engine.installSizeMb > 0)
      note.textContent = '本机没有能跑 WebGPU 的渲染引擎，按钮不可用。'
        + (offer ? `装一个即可：npx playwright install chromium（约 ${offer.installSizeMb} MB）` : '')
        + ' / No engine on this machine can render WebGPU, so this is disabled.'
    }
  } catch (error) {
    button.disabled = true
    note.className = 'note warn'
    note.textContent = `检查渲染引擎失败 / could not check: ${error?.message ?? error}`
  }
}

async function load() {
  const machine = await ask('state', {})
  state.machine = machine
  state.skins = machine.skins
  renderProfiles()
  render()
  loadEngine().catch(() => {})
  loadOpacity().catch(() => {})
  // A bake outlives this panel: it is the worker's job, not the page's. If one
  // is running when the panel opens, adopt it rather than showing an Apply
  // button that would refuse with "a bake is already running".
  ask('bake.status', {}).then((status) => {
    if (!status.running) return
    bakeJobId = status.jobId
    setBaking(true)
    watchBake(true)
    $('note').className = 'note'
    $('note').textContent = status.message ?? '正在烘焙… / baking…'
  }).catch(() => {})
  try {
    const catalogue = await ask('aerial.list', {})
    state.aerials = catalogue.assets
    state.aerialMeta = catalogue
    renderFilters()
    render()
  } catch (error) {
    $('aerial-note').textContent = String(error?.message ?? error)
  }
}

/* ---- boot -------------------------------------------------------------- */

sheen = createSheen($('sheen'), { plain: window.matchMedia('(prefers-reduced-motion: reduce)').matches })

// Orca's panel frame does not load a nested iframe, so the live ocean is a
// panel of its own. Nothing here can focus another panel — `commands.run` has
// no action for it — so this says where it is rather than failing silently.
/* ---- wallpaper strength ------------------------------------------------- */

// The theme's own background opacity, which is the only one a plugin can set.
// Orca's separate "Background Opacity" app setting is not in the plugin API at
// all and still has to be below 1, or Orca drops the wallpaper entirely.
async function loadOpacity() {
  try {
    const answer = await ask('wallpaper.opacity', {})
    const value = answer.value ?? 0.9
    $('opacity').value = String(value)
    $('opacity-value').textContent = Number(value).toFixed(2)
  } catch {
    $('opacity-row').hidden = true
  }
}

let opacityTimer = null
$('opacity').addEventListener('input', () => {
  const value = Number($('opacity').value)
  $('opacity-value').textContent = value.toFixed(2)
  // Dragging a slider fires continuously; only the value they settle on is
  // worth a round trip to the worker.
  clearTimeout(opacityTimer)
  opacityTimer = setTimeout(async () => {
    try {
      await ask('wallpaper.opacity', { value })
      $('note').className = 'note'
      $('note').textContent = `壁纸显影 ${value.toFixed(2)}，按「应用」生效 / set to ${value.toFixed(2)}; press Apply to rebuild`
    } catch (error) {
      $('note').className = 'note warn'
      $('note').textContent = `存不下 / could not save: ${error?.message ?? error}`
    }
  }, 220)
})

/* ---- baking ------------------------------------------------------------ */

// A bake runs for minutes, so the worker hands back a job id immediately and
// reports itself through events. Nothing here waits on it; the panel stays
// usable and the button becomes a cancel.
let bakeJobId = null

function setBaking(on) {
  bakeJobId = on ? bakeJobId : null
  if (!on) watchBake(false)
  const button = $('rebake')
  button.disabled = false
  button.textContent = on
    ? '取消烘焙 / Cancel'
    : '应用为壁纸 / Apply as wallpaper'
  $('apply').disabled = on
  $('refresh').disabled = on
  if (!on) setProgress(0)
}

// The panel's idea of "a bake is running" is driven by events, and an event
// can be missed: the worker is reaped when idle, a second click can start a
// second job, and a completion then arrives for a job id this panel never
// stored. Without reconciling, the button sits on "Cancel" forever and the
// only way out is reloading the panel. So the worker's own bake.status is the
// source of truth, and it is checked whenever the panel thinks it is baking.
let bakeWatch = null

function watchBake(on) {
  clearInterval(bakeWatch)
  bakeWatch = null
  if (!on) return
  bakeWatch = setInterval(async () => {
    try {
      const status = await ask('bake.status', {})
      if (!status.running) {
        // It finished while we were not listening; stop pretending otherwise.
        setBaking(false)
        if ($('note').textContent.indexOf('烘焙') === -1) {
          $('note').className = 'note'
          $('note').textContent = '烘焙结束 / the bake finished'
        }
      }
    } catch { /* the next tick tries again */ }
  }, 8000)
}

async function startBake() {
  $('note').className = 'note'
  $('note').textContent = '准备中… / preparing…'
  try {
    const answer = await ask('bake.start', {})
    bakeJobId = answer.jobId
    setBaking(true)
    watchBake(true)
    $('note').textContent = `用 ${answer.engine} 渲染 SEA ${answer.settings.sea} · TIME ${answer.settings.time}`
      + ` / rendering with ${answer.engine}`
  } catch (error) {
    // Everything that can be known before the work starts — no engine, a bake
    // already running — fails here, in the click, with its own words.
    $('note').className = 'note warn'
    $('note').textContent = `开始不了 / could not start: ${error?.message ?? error}`
    setBaking(false)
  }
}

async function cancelBake() {
  $('note').textContent = '取消中… / cancelling…'
  try { await ask('bake.cancel', { jobId: bakeJobId }) } catch { /* the event tells us either way */ }
}

$('rebake').addEventListener('click', () => {
  if (bakeJobId) cancelBake()
  else startBake()
})

orca.plugin.on('bake.progress', (payload) => {
  if (payload.jobId !== bakeJobId) return
  if (typeof payload.fraction === 'number') setProgress(payload.fraction)
  if (payload.message) {
    $('note').className = 'note'
    $('note').textContent = payload.message
  }
})

orca.plugin.on('bake.done', (payload) => {
  if (payload.jobId !== bakeJobId) return
  setBaking(false)
  $('note').className = 'note'
  const minutes = (payload.tookMs / 60000).toFixed(1)
  $('note').textContent = `壁纸好了：${payload.skinId}，${payload.engine} 渲了 ${minutes} 分钟。`
    + `到 设置 → 外观 里选「开放海（自定）」/ baked in ${minutes} min; pick "Open Sea (yours)" in Settings → Appearance`
  load().catch(() => {})
})

orca.plugin.on('bake.failed', (payload) => {
  if (payload.jobId !== bakeJobId) return
  setBaking(false)
  $('note').className = 'note warn'
  $('note').textContent = `烘焙失败 / bake failed: ${payload.message}`
})

orca.plugin.on('bake.cancelled', (payload) => {
  if (payload.jobId !== bakeJobId) return
  setBaking(false)
  $('note').className = 'note'
  $('note').textContent = '已取消，没有改动任何主题 / cancelled; no theme was changed'
})

$('open-ocean').addEventListener('click', () => {
  $('note').className = 'note'
  $('note').textContent = '在右侧栏切到 “Open Sea” 标签 / switch to the "Open Sea" tab in this sidebar'
})

$('apply').addEventListener('click', apply)
$('refresh').addEventListener('click', () => { setBusy(true, '刷新中… / refreshing…'); load().finally(() => setBusy(false, '')) })

orca.plugin.on('build.progress', (payload) => {
  if (typeof payload.fraction === 'number') setProgress(payload.fraction)
  if (payload.message) $('note').textContent = payload.message
})

// The theme can change under us; the glass reads from Orca's variables, so it
// only needs to re-evaluate which mode it is in.
orca.on('theme', () => applyGlassMode())

load().catch(error => {
  $('headline').textContent = '读不到状态 / could not read state'
  $('note').textContent = String(error?.message ?? error)
  $('note').className = 'note warn'
})
