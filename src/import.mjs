// Registering a new skin from a file on this machine or from a macOS
// system wallpaper. Only a tiny skin.json is written; the wallpaper itself
// stays where it is and is transcoded into the cache at build time.
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { paths } from './paths.mjs'
import { listSystemWallpapers, guessKind } from './macos.mjs'
import { exists } from './skins.mjs'

export function slugify(value) {
  const slug = String(value)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9一-龥]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  return slug || 'skin'
}

async function uniqueId(base) {
  let id = base
  let n = 2
  while (await exists(resolve(paths.skins, id, 'skin.json'))) { id = `${base}-${n}`; n += 1 }
  return id
}

async function writeSkin(skin) {
  const dir = resolve(paths.skins, skin.id)
  await mkdir(dir, { recursive: true })
  await writeFile(resolve(dir, 'skin.json'), `${JSON.stringify(skin, null, 2)}\n`, 'utf8')
  return dir
}

/** Import any local image or video file as a skin. */
export async function importFile(path, options = {}) {
  const absolute = resolve(path)
  if (!await exists(absolute)) throw new Error(`file not found: ${absolute}`)
  const name = options.name ?? basename(absolute, extname(absolute))
  const id = await uniqueId(options.id ?? slugify(name))
  const skin = {
    schemaVersion: 1,
    id,
    name: { zh: name, en: name },
    description: {
      zh: `从本机导入：${absolute}`,
      en: `Imported from this machine: ${absolute}`,
    },
    bases: options.bases ?? ['dark', 'light'],
    background: { opacity: options.opacity ?? 0.6, size: 'cover', position: 'center' },
    source: { kind: 'local', path: absolute, mediaKind: guessKind(absolute), name },
  }
  const dir = await writeSkin(skin)
  return { skin, dir }
}

/** Import one of this Mac's own wallpapers by catalog id, name or index. */
export async function importSystemWallpaper(selector, options = {}) {
  const catalog = await listSystemWallpapers()
  if (!catalog.length) throw new Error('no macOS wallpapers were found on this machine')
  const index = Number(selector)
  const found = Number.isInteger(index) && index >= 1 && index <= catalog.length
    ? catalog[index - 1]
    : catalog.find(item => item.id === selector)
      ?? catalog.find(item => item.name.toLowerCase() === String(selector).toLowerCase())
      ?? catalog.find(item => item.name.toLowerCase().includes(String(selector).toLowerCase()))
  if (!found) throw new Error(`no macOS wallpaper matches "${selector}" (run: orca-skins system)`)

  const id = await uniqueId(options.id ?? slugify(found.name))
  const skin = {
    schemaVersion: 1,
    id,
    name: { zh: found.name, en: found.name },
    description: {
      zh: `macOS 系统动态壁纸（${found.group}）。素材保存在系统目录，不随本仓库分发。`,
      en: `macOS system wallpaper (${found.group}). The media stays in the system folder and is never redistributed.`,
    },
    credit: 'Apple Inc. — macOS system wallpaper, read locally, not redistributed',
    bases: options.bases ?? ['dark', 'light'],
    background: { opacity: options.opacity ?? 0.6, size: 'cover', position: 'center' },
    source: { kind: 'macos', candidates: [found.id, found.path] },
  }
  const dir = await writeSkin(skin)
  return { skin, dir, wallpaper: found }
}

export { readFile }
