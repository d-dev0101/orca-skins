// Apple's Aerial catalogue, served from Apple's own public CDN.
//
// This is the same catalogue the Apple TV screen saver uses, and the same one
// JohnCoates/Aerial has read for years. It is a plain public CDN: no Apple
// hardware, account or OS is needed, so this source works on macOS, Windows
// and Linux alike.
//
// Nothing from Apple is ever stored in this repository. The catalogue is cached
// under ~/.orca-skins/cache/_catalog and the videos are streamed straight from
// Apple's servers into a short local loop. See docs/registry.md.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { paths } from './paths.mjs'
import { httpGet, httpSize } from './net.mjs'

export const CDN = 'https://sylvan.apple.com/Aerials'
export const SNAPSHOTS = 'https://sylvan.apple.com/Aerials/jjGqDwCNrOsVJ4of6uSVr/snapshots'

// Verified 2026-12-22 against the live CDN: -13 through -16 exist (all last
// modified 2023-05-17), -17 and above are 404. Newest first; a later tar wins.
export const TARBALLS = ['resources-16.tar', 'resources-15.tar', 'resources-14.tar', 'resources-13.tar']
// The tvOS 11 list. Only 13 assets and no H.264 rendition, but 11 of them are
// in no tarball, so it is merged in as a supplement rather than used as the source.
export const LEGACY_ENTRIES = `${CDN}/2x/entries.json`

// Apple localises these through a binary-plist strings bundle inside the tar.
// There are exactly four and they have not changed since tvOS 13, so they are
// written out here instead of shipping a bplist parser to every platform.
export const CATEGORIES = Object.freeze({
  AerialCategorySpace: { en: 'Earth', zh: '地球' },
  AerialCategoryLandscapes: { en: 'Landscape', zh: '自然风光' },
  AerialCategoryCities: { en: 'Cityscape', zh: '城市' },
  AerialCategoryUnderwater: { en: 'Underwater', zh: '水下' },
})

// Best first. H.264 plays everywhere; the HEVC renditions are smaller to pull
// but need a decoder, so they are only a fallback for ffmpeg's input side.
export const RENDITIONS = ['url-1080-H264', 'url-1080-SDR', 'url-1080-HDR', 'url-4K-SDR', 'url-4K-HDR']

const CATALOG_TTL_MS = 7 * 24 * 60 * 60 * 1000

function catalogDir() { return join(paths.cache, '_catalog') }
function catalogFile() { return join(catalogDir(), 'apple-aerial.json') }

async function withRetry(label, attempts, work, onProgress) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await work(attempt)
    } catch (error) {
      lastError = error
      if (attempt < attempts) {
        onProgress?.(`${label}: 第 ${attempt} 次失败，重试中 / attempt ${attempt} failed, retrying — ${error.message}`)
        await new Promise(resolve => setTimeout(resolve, 600 * attempt))
      }
    }
  }
  throw lastError
}

function pickRendition(asset) {
  for (const key of RENDITIONS) if (asset[key]) return { key, url: asset[key] }
  return null
}

function normalizeAsset(asset, categoryNames) {
  const rendition = pickRendition(asset)
  if (!rendition) return null
  const categoryKey = (asset.categories ?? []).map(id => categoryNames.get(id)).find(Boolean)
  const category = CATEGORIES[categoryKey] ?? { en: 'Aerial', zh: '航拍' }
  const label = asset.accessibilityLabel || asset.shotID || asset.id
  return {
    id: String(asset.id).toUpperCase(),
    shotId: asset.shotID ?? null,
    name: { en: label, zh: label },
    category: { key: categoryKey ?? null, ...category },
    thumbnail: asset.shotID ? `${SNAPSHOTS}/${asset.shotID}.jpg` : null,
    rendition: rendition.key,
    url: rendition.url,
    renditions: Object.fromEntries(RENDITIONS.filter(key => asset[key]).map(key => [key, asset[key]])),
    // Every asset in this catalogue is a moving aerial clip; Apple ships no
    // stills here. The filter stays so a future catalogue cannot sneak one in.
    moving: true,
  }
}

function mergeEntries(documents) {
  const categoryNames = new Map()
  for (const document of documents) {
    for (const category of document?.categories ?? []) {
      if (category?.id && category?.localizedNameKey) categoryNames.set(category.id, category.localizedNameKey)
    }
  }
  const byId = new Map()
  for (const document of documents) {
    for (const asset of document?.assets ?? []) {
      const normalized = normalizeAsset(asset, categoryNames)
      if (!normalized || !normalized.moving) continue
      // Documents arrive newest first, so the first win is the newest rendition set.
      if (!byId.has(normalized.id)) byId.set(normalized.id, normalized)
    }
  }
  return [...byId.values()].sort((a, b) =>
    (a.category.en.localeCompare(b.category.en)) || a.name.en.localeCompare(b.name.en))
}

/**
 * Fetch and merge Apple's Aerial catalogue. Falls back to the cached copy when
 * the network is unavailable, and says so, instead of failing.
 */
export async function fetchCatalog(options = {}) {
  const onProgress = options.onProgress ?? (() => {})
  const file = catalogFile()
  let cached = null
  try { cached = JSON.parse(await readFile(file, 'utf8')) } catch { /* first run */ }

  const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < CATALOG_TTL_MS
  if (cached && fresh && !options.refresh) return { ...cached, cached: true, offline: false }

  const { extractFiles } = await import('./tar.mjs')
  const documents = []
  const failures = []
  for (const name of TARBALLS) {
    try {
      onProgress(`读取 Apple 清单 / reading Apple catalogue: ${name}`)
      const bytes = await withRetry(name, 3, () => httpGet(`${CDN}/${name}`), onProgress)
      const entries = extractFiles(bytes, ['entries.json']).get('entries.json')
      if (!entries) throw new Error('entries.json missing from the archive')
      documents.push(JSON.parse(entries.toString('utf8')))
    } catch (error) {
      failures.push(`${name}: ${error.message}`)
    }
  }
  try {
    onProgress('读取 Apple 清单 / reading Apple catalogue: 2x/entries.json')
    documents.push(JSON.parse((await withRetry('2x', 2, () => httpGet(LEGACY_ENTRIES), onProgress)).toString('utf8')))
  } catch (error) {
    failures.push(`2x/entries.json: ${error.message}`)
  }

  if (!documents.length) {
    if (cached) return { ...cached, cached: true, offline: true, failures }
    throw new Error(
      `could not reach Apple's catalogue and nothing is cached: ${failures.join('; ')}\n` +
      '取不到 Apple 清单，本地也没有缓存。检查网络后重试，或先用内置皮肤。',
    )
  }

  const catalog = {
    source: 'apple-aerial',
    fetchedAt: new Date().toISOString(),
    assets: mergeEntries(documents),
    failures,
  }
  await mkdir(catalogDir(), { recursive: true })
  await writeFile(file, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
  return { ...catalog, cached: false, offline: false }
}

export async function findAsset(selector, catalog) {
  const list = catalog ?? (await fetchCatalog()).assets
  const needle = String(selector).toLowerCase()
  return list.find(asset => asset.id.toLowerCase() === needle)
    ?? list.find(asset => asset.shotId?.toLowerCase() === needle)
    ?? list.find(asset => asset.name.en.toLowerCase() === needle)
    ?? list.find(asset => asset.name.en.toLowerCase().includes(needle))
    ?? null
}

/** Byte size of a rendition, for showing what a download will cost. */
export async function renditionSize(url) {
  return httpSize(url)
}

export async function catalogAge() {
  try {
    const info = await stat(catalogFile())
    return Date.now() - info.mtimeMs
  } catch {
    return null
  }
}

// --- macOS: prefer what the system has already downloaded ----------------
//
// On a Mac the cleanest path is not to fetch anything at all. macOS downloads
// Apple's aerials itself when the user picks one in System Settings, and parks
// them in com.apple.idleassetsd. If the file is already there we read it
// locally: no traffic, no waiting, and Apple's media never leaves Apple's own
// directory. The CDN path stays as the fallback, and as the only path on
// Windows and Linux.
import { platform } from 'node:os'

export const IDLE_ASSET_DIRS = [
  // Newer macOS keeps what the user downloads from the Wallpaper settings here.
  `${process.env.HOME ?? ''}/Library/Application Support/com.apple.wallpaper/aerials/videos`,
  '/Library/Application Support/com.apple.idleassetsd/Customer/4KSDR240FPS',
  '/Library/Application Support/com.apple.idleassetsd/Customer/4KHDR240FPS',
  '/Library/Application Support/com.apple.idleassetsd/Customer/1080SDR240FPS',
  '/Library/Application Support/com.apple.idleassetsd/Customer/1080HDR240FPS',
]

// Verified on macOS 27: opening this URL launches System Settings. Only a
// process can open it — a sandboxed panel's `shell.openExternal` is limited to
// http, https and mailto — so the worker runs `open` for it.
export const WALLPAPER_SETTINGS_URL = 'x-apple.systempreferences:com.apple.Wallpaper-Settings.extension'

/** Index the aerials macOS has already downloaded, keyed by asset id. */
export async function localAerials() {
  if (platform() !== 'darwin') return new Map()
  const { readdir } = await import('node:fs/promises')
  const found = new Map()
  for (const dir of IDLE_ASSET_DIRS) {
    let entries = []
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.mov')) continue
      const id = entry.name.slice(0, -4).toUpperCase()
      if (!found.has(id)) found.set(id, join(dir, entry.name))
    }
  }
  return found
}

/**
 * The catalogue, with each asset marked by where it can be read from:
 *   `local`  — macOS already downloaded it; use the file, no traffic
 *   `remote` — only on Apple's CDN
 * On macOS a `local` asset is always preferred.
 */
export async function catalogWithLocal(options = {}) {
  const [catalog, local] = await Promise.all([fetchCatalog(options), localAerials()])
  const assets = catalog.assets.map(asset => {
    const path = local.get(asset.id) ?? null
    return {
      ...asset,
      localPath: path,
      availability: path ? 'local' : 'remote',
      // What a preview or a build should actually read.
      sourceUrl: path ?? asset.url,
    }
  })
  return { ...catalog, assets, localCount: assets.filter(asset => asset.localPath).length, canUseSystemSettings: platform() === 'darwin' }
}

/** Open macOS's wallpaper settings so the system downloads the asset itself. */
export async function openWallpaperSettings() {
  if (platform() !== 'darwin') {
    return { opened: false, reason: 'macOS only' }
  }
  const { run } = await import('./media.mjs')
  const { code, stderr } = await run('open', ['-g', WALLPAPER_SETTINGS_URL])
  return code === 0 ? { opened: true } : { opened: false, reason: stderr.trim() || `open exited ${code}` }
}

/**
 * Wait for macOS to finish downloading an asset after the user picked it in
 * System Settings. Polls the asset directories; cheap, and stops as soon as
 * the file lands or the caller gives up.
 */
export async function waitForLocalAsset(assetId, options = {}) {
  const deadline = Date.now() + (options.timeoutMs ?? 10 * 60_000)
  const everyMs = options.intervalMs ?? 4000
  const id = String(assetId).toUpperCase()
  while (Date.now() < deadline) {
    const local = await localAerials()
    const path = local.get(id)
    if (path) {
      // Wait for the size to settle so we never read a half-written file.
      const { stat } = await import('node:fs/promises')
      const first = await stat(path).catch(() => null)
      await new Promise(resolve => setTimeout(resolve, 2500))
      const second = await stat(path).catch(() => null)
      if (first && second && first.size === second.size && second.size > 0) return { path, settled: true }
    }
    if (options.signal?.aborted) return null
    await new Promise(resolve => setTimeout(resolve, everyMs))
  }
  return null
}
