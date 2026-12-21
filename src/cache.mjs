// The transcode cache under ~/.orca-skins.
//
// It holds wallpapers transcoded from the user's own files and from Apple's
// CDN. It is disposable: anything deleted here is rebuilt on the next install.
// Capped and swept least-recently-used first, so it cannot quietly grow.
import { readdir, stat, rm, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { paths } from './paths.mjs'
import { readState, writeState } from './profiles.mjs'

export const DEFAULT_CAP_BYTES = 512 * 1024 * 1024

async function walk(dir) {
  const found = []
  let entries = []
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return found }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...await walk(path))
    else if (entry.isFile()) {
      const info = await stat(path).catch(() => null)
      if (info) found.push({ path, size: info.size, atimeMs: info.atimeMs, mtimeMs: info.mtimeMs })
    }
  }
  return found
}

/** Everything the cache currently holds, by area. */
export async function usage() {
  const areas = {
    cache: await walk(paths.cache),
    previews: await walk(join(paths.home, 'previews')),
    plugin: await walk(paths.plugin),
  }
  const sum = files => files.reduce((total, file) => total + file.size, 0)
  return {
    total: sum(areas.cache) + sum(areas.previews),
    cache: sum(areas.cache),
    previews: sum(areas.previews),
    plugin: sum(areas.plugin),
    files: areas.cache.length + areas.previews.length,
  }
}

export async function capBytes() {
  const state = await readState()
  return Number(state.cacheCapBytes) > 0 ? Number(state.cacheCapBytes) : DEFAULT_CAP_BYTES
}

export async function setCap(bytes) {
  return writeState({ cacheCapBytes: Math.max(64 * 1024 * 1024, Math.floor(bytes)) })
}

/**
 * Delete least-recently-used files until the cache fits its cap. `keep` holds
 * paths the current build still needs, which are never swept.
 */
export async function sweep(options = {}) {
  const cap = options.capBytes ?? await capBytes()
  const keep = new Set(options.keep ?? [])
  const files = [...await walk(paths.cache), ...await walk(join(paths.home, 'previews'))]
    .filter(file => !keep.has(file.path))
  let total = files.reduce((sum, file) => sum + file.size, 0)
  if (total <= cap) return { removed: 0, freed: 0, total, cap }

  // Oldest access first; mtime is the fallback on file systems without atime.
  files.sort((a, b) => (a.atimeMs || a.mtimeMs) - (b.atimeMs || b.mtimeMs))
  let removed = 0
  let freed = 0
  for (const file of files) {
    if (total <= cap) break
    await rm(file.path, { force: true }).catch(() => {})
    total -= file.size
    freed += file.size
    removed += 1
  }
  return { removed, freed, total, cap }
}

/** Mark a cache entry as used so the sweep keeps the skins people actually use. */
export async function touch(path) {
  const now = new Date()
  await utimes(path, now, now).catch(() => {})
}

export async function clear(area = 'all') {
  if (area === 'all' || area === 'cache') await rm(paths.cache, { recursive: true, force: true })
  if (area === 'all' || area === 'previews') await rm(join(paths.home, 'previews'), { recursive: true, force: true })
}
