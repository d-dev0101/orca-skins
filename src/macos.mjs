// Discovery of macOS's own wallpapers. Everything here only READS the system
// locations; nothing from Apple is ever copied into this repository.
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { homedir, platform } from 'node:os'

export const SYSTEM_DESKTOP_PICTURES = '/System/Library/Desktop Pictures'
export const SYSTEM_WALLPAPERS = `${SYSTEM_DESKTOP_PICTURES}/.wallpapers`
export const AERIAL_ROOTS = [
  '/Library/Application Support/com.apple.idleassetsd/Customer/4KSDR240FPS',
  '/Library/Application Support/com.apple.idleassetsd/Customer/4KHDR240FPS',
]
export const AERIAL_ENTRIES = '/Library/Application Support/com.apple.idleassetsd/Customer/entries.json'

export function isMac() {
  return platform() === 'darwin'
}

async function exists(path) {
  try { await stat(path); return true } catch { return false }
}

async function listDir(dir) {
  try { return await readdir(dir, { withFileTypes: true }) } catch { return [] }
}

/** Looping .mov wallpapers Apple ships inside `.wallpapers/<Collection>/`. */
async function findSystemVideoWallpapers() {
  const found = []
  for (const group of await listDir(SYSTEM_WALLPAPERS)) {
    if (!group.isDirectory()) continue
    const dir = join(SYSTEM_WALLPAPERS, group.name)
    for (const entry of await listDir(dir)) {
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== '.mov') continue
      // Portrait cuts letterbox badly behind a wide window.
      if (/portrait/i.test(entry.name)) continue
      found.push({
        kind: 'system-video',
        id: `system-video:${group.name}/${entry.name}`,
        name: basename(entry.name, extname(entry.name)),
        group: group.name,
        path: join(dir, entry.name),
        dynamic: true,
      })
    }
  }
  return found
}

/** Apple's Aerial screensaver clips, which double as desktop wallpapers. */
async function findAerialWallpapers() {
  let labels = new Map()
  try {
    const raw = JSON.parse(await readFile(AERIAL_ENTRIES, 'utf8'))
    for (const asset of raw?.assets ?? []) {
      if (asset?.id) labels.set(String(asset.id).toUpperCase(), asset.accessibilityLabel || asset.id)
    }
  } catch { /* entries.json is optional; fall back to the file name */ }

  const found = []
  for (const root of AERIAL_ROOTS) {
    for (const entry of await listDir(root)) {
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== '.mov') continue
      const id = basename(entry.name, extname(entry.name)).toUpperCase()
      found.push({
        kind: 'aerial',
        id: `aerial:${id}`,
        assetId: id,
        name: labels.get(id) ?? id,
        group: 'Aerial',
        path: join(root, entry.name),
        dynamic: true,
      })
    }
  }
  return found
}

/**
 * Multi-image `.heic` desktops (Apple's "dynamic desktop" / "solar" pictures).
 * One HEIC holds every time-of-day frame; `media.mjs` turns them into a loop.
 */
async function findHeicWallpapers() {
  const found = []
  const roots = [
    SYSTEM_DESKTOP_PICTURES,
    join(homedir(), 'Library/Application Support/com.apple.mobileAssetDesktop'),
    '/Library/Application Support/com.apple.mobileAssetDesktop',
  ]
  for (const root of roots) {
    for (const entry of await listDir(root)) {
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== '.heic') continue
      found.push({
        kind: 'heic',
        id: `heic:${entry.name}`,
        name: basename(entry.name, extname(entry.name)),
        group: 'Desktop Pictures',
        path: join(root, entry.name),
        dynamic: true,
      })
    }
  }
  for (const group of await listDir(SYSTEM_WALLPAPERS)) {
    if (!group.isDirectory()) continue
    const dir = join(SYSTEM_WALLPAPERS, group.name)
    for (const entry of await listDir(dir)) {
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== '.heic') continue
      found.push({
        kind: 'heic',
        id: `heic:${group.name}/${entry.name}`,
        name: basename(entry.name, extname(entry.name)),
        group: group.name,
        path: join(dir, entry.name),
        dynamic: true,
      })
    }
  }
  return found
}

/** Every macOS wallpaper this Mac can offer, best (most animated) first. */
export async function listSystemWallpapers() {
  if (!isMac()) return []
  const groups = await Promise.all([
    findSystemVideoWallpapers(),
    findAerialWallpapers(),
    findHeicWallpapers(),
  ])
  const seen = new Set()
  const all = []
  for (const item of groups.flat()) {
    if (seen.has(item.path)) continue
    seen.add(item.path)
    all.push(item)
  }
  return all
}

/**
 * Resolve a recipe's `candidates` against this Mac. A candidate is an absolute
 * path, a `kind:id` from `listSystemWallpapers()`, or a case-insensitive name.
 */
export async function resolveCandidates(candidates, catalog) {
  const items = catalog ?? await listSystemWallpapers()
  for (const candidate of candidates ?? []) {
    if (candidate.startsWith('/')) {
      if (await exists(candidate)) {
        const known = items.find(item => item.path === candidate)
        return known ?? { kind: guessKind(candidate), id: `path:${candidate}`, name: basename(candidate, extname(candidate)), group: 'Custom', path: candidate, dynamic: true }
      }
      continue
    }
    const byId = items.find(item => item.id === candidate)
    if (byId) return byId
    const byName = items.find(item => item.name.toLowerCase() === candidate.toLowerCase())
    if (byName) return byName
    const byPrefix = items.find(item => item.id.toLowerCase().startsWith(candidate.toLowerCase()))
    if (byPrefix) return byPrefix
  }
  return null
}

export function guessKind(path) {
  const ext = extname(path).toLowerCase()
  if (ext === '.heic' || ext === '.heif') return 'heic'
  if (['.mov', '.mp4', '.m4v', '.webm', '.mkv'].includes(ext)) return 'system-video'
  return 'still'
}
