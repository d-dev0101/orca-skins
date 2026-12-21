#!/usr/bin/env node
// orca-skins — 在 Orca 里切换动态壁纸皮肤 / dynamic wallpaper skins for Orca
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { platform } from 'node:os'
import { paths } from '../src/paths.mjs'
import { PLUGIN_ID } from '../src/constants.mjs'
import { loadSkins, resolveSource, exists } from '../src/skins.mjs'
import { listSystemWallpapers, isMac } from '../src/macos.mjs'
import { buildPlugin } from '../src/build.mjs'
import { importFile, importSystemWallpaper, slugify } from '../src/import.mjs'
import { findFfmpeg } from '../src/media.mjs'
import { findOrca, validatePlugin, installPlugin, uninstallPlugin, listPlugins, pluginSystemOn } from '../src/orca.mjs'
import { listSources } from '../src/registry.mjs'
import { catalogWithLocal, findAsset, openWallpaperSettings, waitForLocalAsset, catalogAge } from '../src/aerial.mjs'
import { PROFILES, resolveProfile, detectProfile, readState, writeState } from '../src/profiles.mjs'
import * as cache from '../src/cache.mjs'
import { buildStudio, STUDIO_ID } from '../src/studio.mjs'

const out = line => process.stdout.write(`${line}\n`)
const err = line => process.stderr.write(`${line}\n`)
const mb = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`

const USAGE = `orca-skins — 在 Orca 里切换动态壁纸皮肤

皮肤 / Skins:
  orca-skins list                    列出所有皮肤 / list skins
  orca-skins import <file>           导入本机图片或视频 / import a local file
  orca-skins import --system <n|名字>  导入一张 macOS 系统壁纸 / a macOS wallpaper
  orca-skins remove <id>             删除导入的皮肤 / remove an imported skin

macOS 自带壁纸 / macOS wallpapers (macOS only):
  orca-skins system [关键字]          列出本机的 macOS 壁纸 / list this Mac's wallpapers

Apple Aerial:
  orca-skins aerial [关键字] [--refresh]   列出 Apple 的航拍壁纸，标出本机是否已下载
  orca-skins add <id|名字>                 把一个 aerial 注册成皮肤 / register one as a skin
  orca-skins download <id|名字>            让 macOS 自己去下载它 / let macOS download it

安装 / Installing:
  orca-skins build [--force] [--only a,b] [--profile p]
  orca-skins install [--force] [--profile p]
  orca-skins uninstall

面板插件 / The studio panel:
  orca-skins studio build            生成面板插件目录 / assemble the panel plugin
  orca-skins studio install          生成并安装（需要授权）/ assemble and install (needs approval)
  orca-skins studio uninstall        卸载面板插件 / remove the panel plugin

机器与缓存 / Machine and cache:
  orca-skins status                  环境自检 / check this machine
  orca-skins power <full|eco|still|auto>   省电档位 / power profile
  orca-skins cache [--clear] [--cap <MB>]  缓存用量与清理 / cache usage and cleanup
  orca-skins sources                 在线皮肤源 / online sources

选项 / Options:
  --force     重新转码，忽略缓存 / re-encode, ignore the cache
  --only      只处理这些皮肤 id / only these skin ids
  --profile   full | eco | still | auto
  --json      机器可读输出 / machine-readable output

安装后：Orca → 设置 → 外观 → 主题里选择皮肤，并把「Background Opacity」调到 1 以下，
壁纸才会显示在半透明界面下方。
After installing: pick the skin in Orca → Settings → Appearance, and set
"Background Opacity" below 1 so the wallpaper shows under the translucent UI.
`

function parseArgs(argv) {
  const flags = { force: false, json: false, only: null, system: false, refresh: false, clear: false }
  const rest = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--force') flags.force = true
    else if (arg === '--json') flags.json = true
    else if (arg === '--system') flags.system = true
    else if (arg === '--refresh') flags.refresh = true
    else if (arg === '--clear') flags.clear = true
    else if (arg === '--only') flags.only = (argv[++i] ?? '').split(',').map(s => s.trim()).filter(Boolean)
    else if (arg === '--profile') flags.profile = argv[++i]
    else if (arg === '--cap') flags.cap = Number(argv[++i])
    else if (arg === '-h' || arg === '--help') flags.help = true
    else rest.push(arg)
  }
  return { flags, rest }
}

async function cmdList(flags) {
  const skins = await loadSkins()
  const rows = []
  for (const skin of skins) {
    const source = await resolveSource(skin)
    rows.push({
      id: skin.id,
      name: `${skin.name.zh}${skin.name.zh === skin.name.en ? '' : ` / ${skin.name.en}`}`,
      origin: skin.origin,
      bases: skin.bases.join(','),
      available: Boolean(source),
      remote: Boolean(source?.remote),
      source: source ? `${source.kind}: ${source.path}` : '本机缺少素材 / not available here',
    })
  }
  if (flags.json) return out(JSON.stringify({ skins: rows }, null, 2))
  out('皮肤 / Skins:')
  for (const row of rows) {
    out(`  ${row.available ? (row.remote ? '☁' : '✓') : '×'} ${row.id.padEnd(26)} ${row.name}`)
    out(`      ${row.origin} · ${row.bases} · ${row.source}`)
  }
  if (!rows.length) out('  (none)')
}

async function cmdSystem(filter, flags) {
  if (!isMac()) {
    const message = '这台机器不是 macOS，没有系统壁纸目录可读。用 `orca-skins aerial` 走 Apple 的在线源。\n' +
      'Not macOS: there are no system wallpaper folders to read. Use `orca-skins aerial` for the online source.'
    if (flags.json) return out(JSON.stringify({ supported: false, reason: 'macOS only', wallpapers: [] }, null, 2))
    out(message)
    return
  }
  const list = await listSystemWallpapers()
  const shown = filter ? list.filter(item => item.name.toLowerCase().includes(filter.toLowerCase())) : list
  if (flags.json) return out(JSON.stringify({ supported: true, wallpapers: shown }, null, 2))
  out(`本机 macOS 壁纸 / macOS wallpapers on this Mac (${shown.length}):`)
  for (const item of shown) {
    out(`  ${String(list.indexOf(item) + 1).padStart(3)}. [${item.kind}] ${item.name}`)
    out(`       ${item.path}`)
  }
  out('')
  out('导入其中一张 / import one:  orca-skins import --system <序号或名字>')
}

async function cmdAerial(filter, flags) {
  const catalogue = await catalogWithLocal({ refresh: flags.refresh, onProgress: line => !flags.json && out(`  ${line}`) })
  const shown = filter
    ? catalogue.assets.filter(asset =>
      asset.name.en.toLowerCase().includes(filter.toLowerCase())
      || asset.category.en.toLowerCase().includes(filter.toLowerCase()))
    : catalogue.assets
  if (flags.json) {
    return out(JSON.stringify({
      fetchedAt: catalogue.fetchedAt,
      offline: catalogue.offline ?? false,
      localCount: catalogue.localCount,
      canUseSystemSettings: catalogue.canUseSystemSettings,
      assets: shown,
    }, null, 2))
  }
  out(`Apple Aerial（${shown.length} / ${catalogue.assets.length}），本机已有 ${catalogue.localCount} 个`)
  if (catalogue.offline) out('  ! 取不到 Apple 清单，用的是本地缓存 / offline: showing the cached catalogue')
  const byCategory = new Map()
  for (const asset of shown) {
    const key = `${asset.category.zh} / ${asset.category.en}`
    if (!byCategory.has(key)) byCategory.set(key, [])
    byCategory.get(key).push(asset)
  }
  for (const [category, assets] of byCategory) {
    out('')
    out(`  ${category}`)
    for (const asset of assets) {
      const mark = asset.localPath ? '✓ 本机已有 / on this Mac' : '· 未下载 / not downloaded'
      out(`    ${mark.padEnd(26)} ${asset.name.en}`)
      out(`      id ${asset.id}`)
    }
  }
  out('')
  out('注册成皮肤 / register one:  orca-skins add <id 或名字>')
  if (catalogue.canUseSystemSettings) out('让 macOS 下载未下载的 / let macOS fetch one:  orca-skins download <id 或名字>')
}

async function registerAerialSkin(asset, options = {}) {
  const id = options.id ?? `aerial-${slugify(asset.name.en)}`
  const dir = join(paths.skins, id)
  await mkdir(dir, { recursive: true })
  const skin = {
    schemaVersion: 1,
    id,
    name: { zh: asset.name.zh, en: asset.name.en },
    description: {
      zh: `Apple Aerial（${asset.category.zh}）。视频留在 Apple 的服务器或 macOS 自己的目录里，只在本机转码，不随本仓库分发。`,
      en: `Apple Aerial (${asset.category.en}). The video stays on Apple's servers or in macOS's own folder; it is transcoded locally and never redistributed.`,
    },
    credit: 'Apple Inc. — Aerial wallpaper. Read from Apple or from macOS, never redistributed.',
    bases: ['dark', 'light'],
    background: { opacity: 0.58, size: 'cover', position: 'center' },
    preview: asset.thumbnail ?? null,
    source: {
      kind: 'remote',
      registry: 'apple-aerial',
      ref: asset.id,
      name: asset.name.en,
      url: asset.url,
      thumbnail: asset.thumbnail,
    },
  }
  await writeFile(join(dir, 'skin.json'), `${JSON.stringify(skin, null, 2)}\n`, 'utf8')
  return { skin, dir }
}

async function cmdAddAerial(selector, flags) {
  if (!selector) { err('缺少参数 / missing argument'); process.exitCode = 1; return }
  const catalogue = await catalogWithLocal()
  const asset = await findAsset(selector, catalogue.assets)
  if (!asset) { err(`没找到这个 aerial / no aerial matches "${selector}" (orca-skins aerial)`); process.exitCode = 1; return }
  const { skin, dir } = await registerAerialSkin(asset)
  if (flags.json) return out(JSON.stringify({ skin, dir, availability: asset.availability }, null, 2))
  out(`✓ 已登记皮肤 / registered skin: ${skin.id}`)
  out(`  ${asset.name.en} · ${asset.category.zh} / ${asset.category.en}`)
  out(asset.localPath
    ? `  本机已有，直接用 / already on this Mac: ${asset.localPath}`
    : `  本机没有，构建时从 Apple 流式转码 / not local: streamed from Apple at build time`)
  if (!asset.localPath && isMac()) out(`  想让 macOS 自己下载：orca-skins download ${asset.id}`)
  out('')
  out('下一步 / next:  orca-skins install')
}

async function cmdDownload(selector, flags) {
  if (!isMac()) {
    err('这条路径只在 macOS 上有：Windows 和 Linux 直接用 `orca-skins add`，构建时从 Apple 流式转码。')
    err('macOS only. On Windows and Linux use `orca-skins add`; the clip is streamed from Apple at build time.')
    process.exitCode = 1
    return
  }
  const catalogue = await catalogWithLocal()
  const asset = await findAsset(selector, catalogue.assets)
  if (!asset) { err(`没找到这个 aerial / no aerial matches "${selector}"`); process.exitCode = 1; return }
  if (asset.localPath) {
    out(`✓ 本机已经有了 / already downloaded: ${asset.localPath}`)
    return
  }
  const opened = await openWallpaperSettings()
  if (!opened.opened) { err(`打不开系统设置 / could not open System Settings: ${opened.reason}`); process.exitCode = 1; return }
  out('已打开「系统设置 → 壁纸」。在里面选中这张壁纸，macOS 会自己下载：')
  out('Opened System Settings → Wallpaper. Pick this one there and macOS downloads it itself:')
  out(`  ${asset.name.en} · ${asset.category.zh} / ${asset.category.en}`)
  out('')
  out('正在等它下载完（最多 10 分钟，Ctrl-C 可以中断）/ waiting for it to land…')
  const landed = await waitForLocalAsset(asset.id, { timeoutMs: 10 * 60_000 })
  if (!landed) {
    out('还没等到。下载完以后再跑一次 `orca-skins add` 就会自动用本机文件。')
    out('Not yet. Run `orca-skins add` again once it finishes and the local file is used automatically.')
    return
  }
  out(`✓ 下载完成 / downloaded: ${landed.path}`)
  await registerAerialSkin(asset)
  out('已登记成皮肤，下一步 / registered; next:  orca-skins install')
}

async function cmdImport(target, flags) {
  if (!target) { err('缺少参数 / missing argument'); process.exitCode = 1; return }
  if (flags.system && !isMac()) {
    err('`--system` 只在 macOS 上有。其他平台用 `orca-skins import <文件>` 或 `orca-skins aerial`。')
    err('`--system` is macOS only. Elsewhere use `orca-skins import <file>` or `orca-skins aerial`.')
    process.exitCode = 1
    return
  }
  const result = flags.system ? await importSystemWallpaper(target) : await importFile(target)
  out(`✓ 已登记皮肤 / registered skin: ${result.skin.id}`)
  out(`  ${result.dir}/skin.json`)
  if (result.wallpaper) out(`  来源 / source: ${result.wallpaper.path}`)
  out('')
  out('下一步 / next:  orca-skins install')
}

async function cmdRemove(id) {
  const dir = join(paths.skins, id)
  if (!await exists(dir)) { err(`没有这个导入的皮肤 / no imported skin: ${id}`); process.exitCode = 1; return }
  await rm(dir, { recursive: true, force: true })
  await rm(join(paths.cache, id), { recursive: true, force: true })
  out(`✓ 已删除 / removed: ${id}`)
}

async function cmdBuild(flags) {
  const state = await readState()
  const result = await buildPlugin({
    force: flags.force,
    only: flags.only,
    profileChoice: flags.profile ?? state.profile ?? 'auto',
    onProgress: line => out(`  ${line}`),
  })
  const swept = await cache.sweep()
  if (flags.json) {
    return out(JSON.stringify({
      outDir: result.outDir,
      profile: result.profile.id,
      themes: result.themes,
      skipped: result.skipped.map(item => ({ id: item.skin.id, reason: item.reason })),
      cache: swept,
    }, null, 2))
  }
  out('')
  out(`✓ 插件目录 / plugin folder: ${result.outDir}`)
  out(`  档位 / profile: ${result.profile.label.zh} ${result.profile.label.en}` +
    `（${result.profile.video ? `${result.profile.width}×${result.profile.height} @${result.profile.fps}fps ${result.profile.seconds}s` : '静帧 still only'}）`)
  out(`  主题 / themes: ${result.themes.length}`)
  for (const theme of result.themes) out(`    - ${theme.title}`)
  for (const item of result.skipped) out(`  ! 跳过 / skipped ${item.skin.id}: ${item.reason}`)
  if (swept.removed) out(`  缓存清理 / cache swept: ${swept.removed} files, ${mb(swept.freed)}`)
  return result
}

async function cmdInstall(flags) {
  const orca = await findOrca()
  if (!orca) { err('未找到 orca 命令 / Orca CLI not found'); process.exitCode = 1; return }
  const build = await cmdBuild({ ...flags, json: false })
  if (!build.themes.length) { err('没有可用的皮肤 / no skin could be built'); process.exitCode = 1; return }

  await pluginSystemOn()
  const validated = await validatePlugin(build.outDir)
  if (validated.code !== 0) {
    err('插件校验失败 / plugin validation failed:')
    err(validated.parsed?.error?.message ?? validated.stderr ?? validated.stdout)
    process.exitCode = 1
    return
  }
  const installed = await installPlugin(build.outDir)
  if (installed.code !== 0) {
    err('安装失败 / install failed:')
    err(installed.parsed?.error?.message ?? installed.stderr ?? installed.stdout)
    process.exitCode = 1
    return
  }
  out('')
  out(`✓ 已安装到 Orca / installed: ${installed.parsed?.result?.pluginKey ?? PLUGIN_ID}`)
  out('')
  out('在 Orca 里启用 / turn it on in Orca:')
  out('  1. 设置 → 外观 → 主题，选择一套 “Orca Skins” 皮肤')
  out('     Settings → Appearance → Theme, pick an "Orca Skins" entry')
  out('  2. 把「Background Opacity」调到 1 以下（建议 0.5–0.7），壁纸才会透出来')
  out('     Lower "Background Opacity" below 1 (0.5–0.7 works well) so the wallpaper shows')
}

async function cmdUninstall() {
  const plugins = await listPlugins()
  const match = plugins.find(plugin => plugin.pluginKey?.endsWith(`.${PLUGIN_ID}`))
  if (!match) { out('Orca 里没有安装 / not installed'); return }
  const result = await uninstallPlugin(match.pluginKey)
  if (result.code !== 0) { err(result.parsed?.error?.message ?? result.stderr); process.exitCode = 1; return }
  out(`✓ 已卸载 / uninstalled: ${match.pluginKey}`)
}

async function cmdStudio(action, flags) {
  const sub = action ?? 'build'
  if (sub === 'uninstall') {
    const plugins = await listPlugins()
    const match = plugins.find(plugin => plugin.pluginKey?.endsWith(`.${STUDIO_ID}`))
    if (!match) { out('面板插件没装 / the studio panel is not installed'); return }
    const result = await uninstallPlugin(match.pluginKey)
    if (result.code !== 0) { err(result.parsed?.error?.message ?? result.stderr); process.exitCode = 1; return }
    out(`✓ 已卸载 / uninstalled: ${match.pluginKey}`)
    return
  }
  const built = await buildStudio()
  if (flags.json && sub === 'build') return out(JSON.stringify({ outDir: built.outDir, lib: built.lib }, null, 2))
  out(`✓ 面板插件目录 / studio folder: ${built.outDir}`)
  out(`  worker 库 / worker library: ${built.lib.length} files`)
  if (sub === 'build') {
    out('')
    out(`装上去 / install it:  orca-skins studio install`)
    return
  }

  await pluginSystemOn()
  const validated = await validatePlugin(built.outDir)
  if (validated.code !== 0) {
    err('插件校验失败 / plugin validation failed:')
    err(validated.parsed?.error?.message ?? validated.stderr ?? validated.stdout)
    process.exitCode = 1
    return
  }
  const installed = await installPlugin(built.outDir)
  if (installed.code === 3 || installed.parsed?.error?.code === 'approval_required') {
    out('')
    out('这个插件要跑自己的代码（下载、转码、调用 orca），所以需要你明确授权。')
    out('It runs its own code (downloading, transcoding, calling orca), so it needs your explicit approval.')
    out('')
    out(installed.parsed?.error?.message ?? installed.stderr)
    process.exitCode = 3
    return
  }
  if (installed.code !== 0) {
    err('安装失败 / install failed:')
    err(installed.parsed?.error?.message ?? installed.stderr ?? installed.stdout)
    process.exitCode = 1
    return
  }
  out(`✓ 已安装 / installed: ${installed.parsed?.result?.pluginKey ?? STUDIO_ID}`)
  out('在 Orca 右侧栏打开 “Skins” 面板 / open the "Skins" panel in Orca\'s right sidebar')
}

async function cmdPower(choice, flags) {
  if (!choice) {
    const state = await readState()
    const resolved = await resolveProfile(state.profile ?? 'auto')
    if (flags.json) return out(JSON.stringify({ chosen: state.profile ?? 'auto', resolved }, null, 2))
    out(`当前档位 / current profile: ${resolved.label.zh} ${resolved.label.en}${resolved.auto ? '（自动 / auto）' : ''}`)
    out(`  ${resolved.note.zh} / ${resolved.note.en}`)
    for (const reason of resolved.detected.reasons) out(`  · ${reason}`)
    out('')
    out('可选 / options:')
    for (const profile of Object.values(PROFILES)) out(`  ${profile.id.padEnd(6)} ${profile.label.zh} ${profile.label.en} — ${profile.note.zh}`)
    out('  auto   按机器能力自动判断 / pick from this machine')
    return
  }
  if (!['full', 'eco', 'still', 'auto'].includes(choice)) {
    err(`未知档位 / unknown profile: ${choice}`)
    process.exitCode = 1
    return
  }
  await writeState({ profile: choice })
  const resolved = await resolveProfile(choice)
  out(`✓ 档位已设为 / profile set to: ${resolved.label.zh} ${resolved.label.en}`)
  out('重新生成并安装才会生效 / rebuild to apply:  orca-skins install --force')
}

async function cmdCache(flags) {
  if (flags.clear) {
    await cache.clear('all')
    out('✓ 缓存已清空 / cache cleared')
    return
  }
  if (Number.isFinite(flags.cap) && flags.cap > 0) {
    await cache.setCap(flags.cap * 1024 * 1024)
    out(`✓ 缓存上限已设为 / cache cap set to ${flags.cap} MB`)
  }
  const used = await cache.usage()
  const cap = await cache.capBytes()
  if (flags.json) return out(JSON.stringify({ ...used, cap }, null, 2))
  out('缓存 / cache')
  out(`  目录 directory   ${paths.home}`)
  out(`  转码 transcodes  ${mb(used.cache)}`)
  out(`  预览 previews    ${mb(used.previews)}`)
  out(`  插件 plugin      ${mb(used.plugin)}`)
  out(`  上限 cap         ${mb(cap)}（最久未用的先删 / least recently used is swept first）`)
  out('')
  out('清空 / clear:  orca-skins cache --clear        改上限 / change the cap:  orca-skins cache --cap 1024')
}

async function cmdStatus(flags) {
  const [ffmpeg, orca, skins, sources, detected, used, age] = await Promise.all([
    findFfmpeg(), findOrca(), loadSkins(), listSources(), detectProfile(), cache.usage(), catalogAge(),
  ])
  const wallpapers = isMac() ? await listSystemWallpapers() : []
  const plugins = orca ? await listPlugins() : []
  const installed = plugins.find(plugin => plugin.pluginKey?.endsWith(`.${PLUGIN_ID}`)) ?? null
  const state = await readState()
  const profile = await resolveProfile(state.profile ?? 'auto')
  const status = {
    platform: platform(),
    ffmpeg,
    orca,
    home: paths.home,
    skins: skins.length,
    systemWallpapers: wallpapers.length,
    installed: installed ? { pluginKey: installed.pluginKey, version: installed.version, status: installed.status } : null,
    onlineSources: sources.length + 1,
    profile: { chosen: state.profile ?? 'auto', resolved: profile.id, reasons: detected.reasons },
    machine: { cores: detected.cores, appleSilicon: detected.appleSilicon, memoryGb: detected.memoryGb, battery: detected.battery, lowPower: detected.lowPower },
    cache: used,
    aerialCatalogAgeHours: age === null ? null : Math.round(age / 3600_000),
  }
  if (flags.json) return out(JSON.stringify(status, null, 2))
  out('环境自检 / status')
  out(`  平台 platform        ${status.platform}${isMac() ? '' : '（系统壁纸导入不可用 / system wallpaper import unavailable）'}`)
  out(`  ffmpeg               ${ffmpeg ?? '× 未找到 not found (brew install ffmpeg)'}`)
  out(`  orca CLI             ${orca ?? '× 未找到 not found'}`)
  out(`  数据目录 data dir    ${status.home}`)
  out(`  皮肤 skins           ${status.skins}`)
  if (isMac()) out(`  本机系统壁纸         ${status.systemWallpapers}`)
  out(`  已安装 installed     ${installed ? `${installed.pluginKey} v${installed.version} (${installed.status})` : '×'}`)
  out(`  档位 profile         ${profile.label.zh} ${profile.label.en}${profile.auto ? '（自动 auto）' : ''}`)
  for (const reason of detected.reasons) out(`                       · ${reason}`)
  out(`  机器 machine         ${detected.cores} cores · ${detected.memoryGb} GB · ${detected.appleSilicon ? 'Apple Silicon' : platform()}${detected.battery ? ' · 电池 battery' : ''}${detected.lowPower ? ' · 低电量 low power' : ''}`)
  out(`  缓存 cache           ${mb(used.cache + used.previews)}`)
  out(`  Apple 清单 catalogue ${age === null ? '未取过 / never fetched' : `${Math.round(age / 3600_000)} 小时前 / hours old`}`)
}

async function cmdSources(flags) {
  const sources = await listSources()
  const builtin = { name: 'apple-aerial', url: 'https://sylvan.apple.com/Aerials/', builtin: true }
  if (flags.json) return out(JSON.stringify({ sources: [builtin, ...sources] }, null, 2))
  out('在线皮肤源 / online skin sources')
  out(`  ${builtin.name.padEnd(16)} ${builtin.url}  （内置 built in）`)
  for (const source of sources) out(`  ${String(source.name).padEnd(16)} ${source.url}`)
  if (!sources.length) {
    out('')
    out(`自己加一个 / add your own: ${join(paths.home, 'sources.json')}，格式见 docs/registry.md`)
  }
}

async function main() {
  const [first, ...argv] = process.argv.slice(2)
  const command = first === '-h' || first === '--help' ? 'help' : first
  const { flags, rest } = parseArgs(argv)
  if (!command || flags.help || command === 'help') return out(USAGE)
  await mkdir(paths.home, { recursive: true })
  switch (command) {
    case 'list': return cmdList(flags)
    case 'system': return cmdSystem(rest[0], flags)
    case 'aerial': return cmdAerial(rest[0], flags)
    case 'add': return cmdAddAerial(rest[0], flags)
    case 'download': return cmdDownload(rest[0], flags)
    case 'import': return cmdImport(rest[0], flags)
    case 'remove': return cmdRemove(rest[0])
    case 'build': return void await cmdBuild(flags)
    case 'install': return cmdInstall(flags)
    case 'uninstall': return cmdUninstall()
    case 'studio': return cmdStudio(rest[0], flags)
    case 'power': return cmdPower(rest[0], flags)
    case 'cache': return cmdCache(flags)
    case 'status': return cmdStatus(flags)
    case 'sources': return cmdSources(flags)
    default:
      err(`未知命令 / unknown command: ${command}`)
      out(USAGE)
      process.exitCode = 1
  }
}

main().catch(error => {
  err(`✗ ${error?.message ?? error}`)
  process.exitCode = 1
})
