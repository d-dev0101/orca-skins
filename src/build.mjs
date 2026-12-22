// Generating the Orca plugin folder. The folder lives in ~/.orca-skins/plugin,
// never in the repository, because it holds wallpaper media taken from the
// user's own machine.
import { mkdir, rm, writeFile, copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { paths } from './paths.mjs'
import { PLUGIN_ID, PLUGIN_NAME, ENGINES_ORCA, PLUGIN_LIMITS } from './constants.mjs'
import { loadSkins, materialize, exists } from './skins.mjs'
import { resolveProfile, readState } from './profiles.mjs'
import { run } from './media.mjs'

const BASE_LABEL = { dark: { zh: '深色', en: 'Dark' }, light: { zh: '浅色', en: 'Light' } }

function themeTitle(skin, base) {
  const zh = skin.name.zh ?? skin.id
  const en = skin.name.en ?? skin.id
  const label = BASE_LABEL[base] ?? { zh: base, en: base }
  const name = zh === en ? zh : `${zh} · ${en}`
  return `${name}（${label.zh}）`
}

/**
 * How strongly the wallpaper is painted, 0 to 1.
 *
 * Orca turns this into a veil of the theme's own background colour drawn over
 * the wallpaper: `--orca-theme-background-veil: color-mix(in srgb,
 * var(--background) calc(100% - var(--orca-theme-background-opacity) * 100%),
 * transparent)`. So 1 is no veil and the wallpaper at full strength, and the
 * old default of 0.6 was painting 40% of the background colour over the sea,
 * which is what made it look washed out.
 *
 * This is the only opacity a plugin can set. Orca's own Background Opacity
 * setting is separate, is not reachable from the plugin API, and must be below
 * 1 or Orca removes the wallpaper entirely. See docs/orca-notes.md.
 */
function wallpaperOpacity(skin, override) {
  const value = override ?? skin.background.opacity
  const number = Number(value)
  if (!Number.isFinite(number)) return skin.background.opacity
  return Math.min(1, Math.max(0, number))
}

function themeFile(skin, base, built, override) {
  const theme = {
    schemaVersion: 1,
    base,
    tokens: built.meta.tokens[base],
    background: {
      path: `media/${skin.id}/poster.webp`,
      ...(built.loop ? { videoPath: `media/${skin.id}/loop.mp4` } : {}),
      opacity: wallpaperOpacity(skin, override),
      size: skin.background.size,
      position: skin.background.position,
    },
  }
  return theme
}

async function writeIcon(dir, poster) {
  const icon = join(dir, 'icon.png')
  const { code } = await run(process.env.ORCA_SKINS_FFMPEG ?? 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', poster,
    '-vf', 'crop=min(iw\\,ih):min(iw\\,ih),scale=256:256', '-frames:v', '1', '-update', '1', icon,
  ])
  return code === 0 && await exists(icon) ? 'icon.png' : null
}

/**
 * Build the plugin folder from every enabled skin that resolves on this
 * machine. Skins whose wallpaper is missing locally are reported, not fatal.
 */
export async function buildPlugin(options = {}) {
  const onProgress = options.onProgress ?? (() => {})
  const profile = options.profile ?? await resolveProfile(options.profileChoice)
  const outDir = options.outDir ?? paths.plugin
  const skins = (await loadSkins()).filter(skin => skin.enabled)
  // One value for every skin: the panel's wallpaper-strength slider. Unset
  // means each skin keeps whatever its own manifest asks for.
  const opacityOverride = options.opacity ?? (await readState()).wallpaperOpacity ?? null
  const selected = options.only?.length ? skins.filter(skin => options.only.includes(skin.id)) : skins

  await rm(outDir, { recursive: true, force: true })
  await mkdir(join(outDir, 'themes'), { recursive: true })
  await mkdir(join(outDir, 'media'), { recursive: true })

  const themes = []
  const built = []
  const skipped = []
  let firstPoster = null

  for (const skin of selected) {
    onProgress(`→ ${skin.id}`)
    let result
    try {
      result = await materialize(skin, { force: options.force, onProgress, profile, onEncodeProgress: options.onEncodeProgress })
    } catch (error) {
      skipped.push({ skin, reason: error.message })
      continue
    }
    if (!result.ok) {
      skipped.push({ skin, reason: '本机找不到这张壁纸 / wallpaper not present on this Mac' })
      continue
    }
    const mediaDir = join(outDir, 'media', skin.id)
    await mkdir(mediaDir, { recursive: true })
    await copyFile(result.poster, join(mediaDir, 'poster.webp'))
    if (result.loop) await copyFile(result.loop, join(mediaDir, 'loop.mp4'))
    firstPoster ??= result.poster

    for (const base of skin.bases) {
      const id = `${skin.id}-${base}`
      await writeFile(
        join(outDir, 'themes', `${id}.json`),
        `${JSON.stringify(themeFile(skin, base, result, opacityOverride), null, 2)}\n`,
        'utf8',
      )
      themes.push({ id, title: themeTitle(skin, base), path: `themes/${id}.json` })
    }
    built.push({ skin, result })
  }

  const icon = firstPoster ? await writeIcon(outDir, firstPoster) : null

  const manifest = {
    manifestVersion: 2,
    id: PLUGIN_ID,
    name: PLUGIN_NAME,
    version: options.version ?? '0.1.0',
    description: `动态壁纸皮肤 · Dynamic wallpaper skins for Orca（${profile.label.zh} / ${profile.label.en}）.`,
    author: { name: 'd-dev0101', url: 'https://github.com/d-dev0101' },
    repository: 'https://github.com/d-dev0101/orca-skins',
    homepage: 'https://github.com/d-dev0101/orca-skins',
    license: 'MIT',
    ...(icon ? { icon } : {}),
    engines: { orca: ENGINES_ORCA },
    execution: 'data',
    contributes: { themes },
  }
  await writeFile(join(outDir, 'orca-plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  await writeFile(join(outDir, 'README.md'), readme(built, skipped), 'utf8')
  await writeFile(join(outDir, '.gitignore'), '*\n', 'utf8')

  // Orca refuses a plugin over its size limit, and says only that it is over,
  // not which skin pushed it there. Every skin costs roughly one video, so a
  // few added aerials plus a baked variant will cross it. Fail here, where we
  // still know the per-skin sizes, rather than let `install` refuse it later.
  await assertFitsOrca(outDir)

  return { outDir, manifest, themes, built, skipped, profile }
}

function readme(built, skipped) {
  const lines = [
    '# Orca Skins（自动生成 / generated）',
    '',
    '这个目录由 `orca-skins build` 生成，请不要手工修改，也不要提交到仓库：',
    '里面的壁纸素材来自你本机的系统壁纸，版权属于各自的作者。',
    '',
    'This folder is generated by `orca-skins build`. Do not edit or commit it:',
    "the wallpaper media inside is transcoded from this Mac's own system wallpapers.",
    '',
    '## 包含的皮肤 / Skins',
    '',
  ]
  for (const { skin, result } of built) {
    lines.push(`- **${skin.name.zh} / ${skin.name.en}** — ${result.meta.source.kind}, ${result.loop ? '动态 video' : '静态 still'}`)
  }
  if (skipped.length) {
    lines.push('', '## 跳过 / Skipped', '')
    for (const item of skipped) lines.push(`- ${item.skin.id}: ${item.reason}`)
  }
  return `${lines.join('\n')}\n`
}

export { readFile }


/** Fail with the per-skin sizes, rather than Orca's byte count on its own. */
export async function assertFitsOrca(outDir) {
  const { readdir, stat } = await import('node:fs/promises')
  let total = 0
  let files = 0
  const perSkin = []
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) { await walk(full); continue }
      const info = await stat(full)
      total += info.size
      files += 1
    }
  }
  await walk(outDir)

  const mediaDir = join(outDir, 'media')
  for (const entry of await readdir(mediaDir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue
    let size = 0
    for (const file of await readdir(join(mediaDir, entry.name))) {
      size += (await stat(join(mediaDir, entry.name, file))).size
    }
    perSkin.push({ id: entry.name, bytes: size })
  }
  perSkin.sort((a, b) => b.bytes - a.bytes)

  if (total <= PLUGIN_LIMITS.maxBytes && files <= PLUGIN_LIMITS.maxFiles) {
    return { bytes: total, files, perSkin, fits: true }
  }

  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`
  const worst = perSkin.slice(0, 4).map(s => `  ${s.id}  ${mb(s.bytes)}`).join('\n')
  throw new Error(
    `这套皮肤装不进 Orca / this build will not fit in Orca\n`
    + `  ${mb(total)} / ${mb(PLUGIN_LIMITS.maxBytes)}，${files} 个文件 / ${PLUGIN_LIMITS.maxFiles}\n`
    + `占得最多的 / largest:\n${worst}\n`
    + `每套皮肤差不多就是一条视频，去掉或停用一两套再来 / each skin is about one video; `
    + `disable one or two and build again`,
  )
}
