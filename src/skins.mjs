// Loading skin definitions and turning each one into real media files.
import { mkdir, readdir, readFile, writeFile, copyFile, stat, rm } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { paths, repoSkinsDir } from './paths.mjs'
import { listSystemWallpapers, resolveCandidates, guessKind } from './macos.mjs'
import { loopFromVideo, loopFromHeic, makePoster, probe, run } from './media.mjs'
import { VIDEO_LIMITS } from './constants.mjs'
import { deriveTokens } from './theme.mjs'

export const SKIN_SCHEMA_VERSION = 1

async function exists(path) {
  try { await stat(path); return true } catch { return false }
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

function normalizeSkin(raw, dir, origin) {
  const id = raw.id ?? basename(dir)
  return {
    schemaVersion: raw.schemaVersion ?? SKIN_SCHEMA_VERSION,
    id,
    dir,
    origin,
    name: typeof raw.name === 'string' ? { zh: raw.name, en: raw.name } : (raw.name ?? { zh: id, en: id }),
    description: typeof raw.description === 'string'
      ? { zh: raw.description, en: raw.description }
      : (raw.description ?? { zh: '', en: '' }),
    author: raw.author ?? null,
    license: raw.license ?? null,
    credit: raw.credit ?? null,
    bases: raw.bases ?? ['dark'],
    // 0.9, not 0.6: Orca paints a veil of the theme's background colour over
    // the wallpaper at (1 - opacity), so 0.6 was covering the picture with 40%
    // flat colour. A little veil still helps body text; see src/build.mjs.
    background: { opacity: 0.9, size: 'cover', position: 'center', ...(raw.background ?? {}) },
    // Stretch time for footage that moves faster than the pace budget. The
    // output frame rate is divided by the same factor, so no frame is ever
    // duplicated and nothing judders. See docs/pacing.md.
    slowdown: Number(raw.slowdown) > 1 ? Math.min(2.5, Number(raw.slowdown)) : 1,
    tokens: raw.tokens ?? null,
    preview: raw.preview ?? null,
    source: raw.source ?? { kind: 'bundled' },
    enabled: raw.enabled !== false,
  }
}

async function loadFrom(root, origin) {
  const skins = []
  let entries = []
  try { entries = await readdir(root, { withFileTypes: true }) } catch { return skins }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = join(root, entry.name, 'skin.json')
    if (!await exists(file)) continue
    try {
      skins.push(normalizeSkin(await readJson(file), join(root, entry.name), origin))
    } catch (error) {
      process.stderr.write(`! skipping ${file}: ${error.message}\n`)
    }
  }
  return skins
}

/** Built-in skins from the repository, plus anything the user imported. */
export async function loadSkins() {
  const builtin = await loadFrom(repoSkinsDir, 'builtin')
  const user = await loadFrom(paths.skins, 'user')
  const byId = new Map()
  for (const skin of [...builtin, ...user]) byId.set(skin.id, skin)
  return [...byId.values()]
}

export async function findSkin(id) {
  return (await loadSkins()).find(skin => skin.id === id) ?? null
}

function cacheKeyFor(skin, sourcePath, info, profile) {
  return createHash('sha256')
    .update(JSON.stringify({
      id: skin.id,
      source: sourcePath,
      size: info?.size ?? 0,
      mtime: Math.round(info?.mtimeMs ?? 0),
      background: skin.background,
      profile: profile ? { id: profile.id, width: profile.width, fps: profile.fps, seconds: profile.seconds, video: profile.video } : null,
      slowdown: skin.slowdown ?? 1,
      version: 5,
    }))
    .digest('hex')
    .slice(0, 16)
}

/**
 * Resolve a skin's source on this machine and produce `poster.webp` plus, when
 * the wallpaper moves, `loop.mp4` — both inside Orca's size limits.
 * Nothing Apple ships is copied into the repository; it is read from the
 * system folders and transcoded into the user's own `~/.orca-skins` cache.
 */
export async function materialize(skin, options = {}) {
  const onProgress = options.onProgress ?? (() => {})
  const resolved = await resolveSource(skin)
  if (!resolved) {
    return { ok: false, reason: 'source-missing', skin }
  }
  const info = resolved.remote ? null : await stat(resolved.path).catch(() => null)
  const key = cacheKeyFor(skin, resolved.path, info, options.profile)
  const outDir = join(paths.cache, skin.id, key)
  const poster = join(outDir, 'poster.webp')
  const loop = join(outDir, 'loop.mp4')
  const meta = join(outDir, 'meta.json')

  if (!options.force && await exists(meta)) {
    const cached = await readJson(meta)
    return { ok: true, skin, source: resolved, dir: outDir, poster, loop: cached.hasVideo ? loop : null, cached: true, meta: cached }
  }

  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  const profile = options.profile ?? null
  const stillOnly = profile ? profile.video === false : false
  let hasVideo = false
  let detail = {}
  if (stillOnly) {
    // Still profile: no decoder ever starts, so nothing is encoded either.
    onProgress(`\u9759\u5e27\u6a21\u5f0f / still only: ${resolved.name}`)
    if (resolved.bundled && skin.source.image) await copyFile(join(skin.dir, skin.source.image), poster)
    else if (resolved.kind === 'heic') await stillFromHeic(resolved.path, poster)
    else await makePoster(resolved.path, poster, { seconds: 1 })
  } else if (resolved.bundled) {
    // Media we ship is already inside Orca's limits: copy it, never re-encode.
    onProgress(`内置素材 / bundled media: ${resolved.name}`)
    const bundledImage = skin.source.image ? join(skin.dir, skin.source.image) : null
    if (bundledImage && await exists(bundledImage)) await copyFile(bundledImage, poster)
    else await makePoster(resolved.path, poster, { seconds: 1 })
    if (resolved.kind === 'system-video') {
      await copyFile(resolved.path, loop)
      hasVideo = true
      detail = await probe(loop)
      detail = { width: detail.width, height: detail.height, seconds: detail.seconds, bytes: (await stat(loop)).size }
    }
  } else if (resolved.kind === 'heic') {
    onProgress(`读取动态 HEIC 帧 / reading HEIC frames: ${resolved.name}`)
    const result = await loopFromHeic(resolved.path, loop, { profile, onEncodeProgress: options.onEncodeProgress })
    hasVideo = Boolean(result?.bytes)
    detail = result ?? {}
    await stillFromHeic(resolved.path, poster)
  } else if (resolved.kind === 'still') {
    onProgress(`处理静态壁纸 / preparing still: ${resolved.name}`)
    await makePoster(resolved.path, poster)
  } else {
    onProgress(`转码循环视频 / encoding loop: ${resolved.name}`)
    const result = await loopFromVideo(resolved.path, loop, { ...options, profile, slowdown: skin.slowdown })
    hasVideo = true
    detail = result
    await makePoster(loop, poster, { seconds: Math.min(1, (result.seconds ?? 2) / 3) })
  }
  if (!hasVideo) await rm(loop, { force: true })

  const tokens = {}
  for (const base of skin.bases) {
    tokens[base] = skin.tokens?.[base] ?? await deriveTokens(poster, base)
  }

  const record = {
    id: skin.id,
    source: { kind: resolved.kind, name: resolved.name, path: resolved.path },
    hasVideo,
    tokens,
    detail,
    builtAt: new Date().toISOString(),
  }
  await writeFile(meta, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return { ok: true, skin, source: resolved, dir: outDir, poster, loop: hasVideo ? loop : null, cached: false, meta: record }
}

/** macOS renders HEIC best itself; use sips when it is there, ffmpeg otherwise. */
async function stillFromHeic(source, output) {
  const png = `${output}.png`
  const sips = await run('sips', ['-s', 'format', 'png', '--resampleWidth', '1920', source, '--out', png])
  if (sips.code === 0 && await exists(png)) {
    await makePoster(png, output)
    await rm(png, { force: true })
    return
  }
  await makePoster(source, output, { streamGroup: 0 })
}

/** Where a skin's wallpaper actually comes from on this machine. */
export async function resolveSource(skin, catalog) {
  const source = skin.source ?? { kind: 'bundled' }
  if (source.kind === 'bundled') {
    const video = source.video ? resolve(skin.dir, source.video) : null
    const image = source.image ? resolve(skin.dir, source.image) : null
    const path = (video && await exists(video)) ? video : (image && await exists(image) ? image : null)
    if (!path) return null
    return { kind: video && await exists(video) ? 'system-video' : 'still', name: skin.name.en, path, bundled: true }
  }
  if (source.kind === 'local') {
    const path = resolve(source.path)
    if (!await exists(path)) return null
    return { kind: source.mediaKind ?? guessKind(path), name: source.name ?? basename(path), path }
  }
  if (source.kind === 'macos') {
    const found = await resolveCandidates(source.candidates, catalog)
    return found ?? null
  }
  if (source.kind === 'remote') {
    // An online source. On macOS we prefer the copy the system already
    // downloaded, so Apple's media never leaves Apple's own directory.
    if (source.registry === 'apple-aerial') {
      const { catalogWithLocal } = await import('./aerial.mjs')
      const catalogue = await catalogWithLocal().catch(() => null)
      const asset = catalogue?.assets.find(item => item.id === String(source.ref).toUpperCase())
      if (asset) {
        return {
          kind: 'system-video',
          id: `apple-aerial:${asset.id}`,
          name: asset.name.en,
          path: asset.sourceUrl,
          remote: asset.availability === 'remote',
          thumbnail: asset.thumbnail,
        }
      }
      // Offline, or Apple changed the catalogue: fall back to the URL we stored.
      if (source.url) return { kind: 'system-video', id: `apple-aerial:${source.ref}`, name: source.name ?? source.ref, path: source.url, remote: true }
      return null
    }
    if (source.url) return { kind: source.mediaKind ?? 'system-video', id: `remote:${source.ref ?? source.url}`, name: source.name ?? source.ref ?? 'remote', path: source.url, remote: true }
    return null
  }
  return null
}

export { exists, readJson, listSystemWallpapers, probe, copyFile, mkdir, writeFile }
