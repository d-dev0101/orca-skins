#!/usr/bin/env node
// orca-skins — 在 Orca 里切换动态壁纸皮肤 / dynamic wallpaper skins for Orca
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { paths } from '../src/paths.mjs'
import { PLUGIN_ID } from '../src/constants.mjs'
import { loadSkins, materialize, resolveSource, exists } from '../src/skins.mjs'
import { listSystemWallpapers, isMac } from '../src/macos.mjs'
import { buildPlugin } from '../src/build.mjs'
import { importFile, importSystemWallpaper } from '../src/import.mjs'
import { findFfmpeg } from '../src/media.mjs'
import { findOrca, validatePlugin, installPlugin, uninstallPlugin, listPlugins, pluginSystemOn } from '../src/orca.mjs'
import { listSources } from '../src/registry.mjs'

const out = line => process.stdout.write(`${line}\n`)
const err = line => process.stderr.write(`${line}\n`)

const USAGE = `orca-skins — 在 Orca 里切换动态壁纸皮肤

用法 / Usage:
  orca-skins list                    列出所有皮肤 / list skins
  orca-skins system [filter]         列出本机 macOS 动态壁纸 / list this Mac's wallpapers
  orca-skins import <file>           导入本机图片或视频 / import a local image or video
  orca-skins import --system <n|名字>  导入一张 macOS 系统壁纸 / import a macOS wallpaper
  orca-skins remove <id>             删除导入的皮肤 / remove an imported skin
  orca-skins build [--force] [--only id,id]
                                     生成插件目录 / build the Orca plugin folder
  orca-skins install [--force]       生成并安装到 Orca / build and install into Orca
  orca-skins uninstall               从 Orca 卸载 / remove the plugin from Orca
  orca-skins status                  环境自检 / check this machine
  orca-skins sources                 在线皮肤源（本版预留）/ online sources (reserved)

选项 / Options:
  --force     重新转码，忽略缓存 / re-encode, ignore the cache
  --only      只处理这些皮肤 id / only these skin ids
  --json      机器可读输出 / machine-readable output

安装后：Orca → 设置 → 外观 → 主题里选择皮肤，并把「Background Opacity」调到 1 以下，
壁纸才会显示在半透明界面下方。
After installing: pick the skin in Orca → Settings → Appearance, and set
"Background Opacity" below 1 so the wallpaper shows under the translucent UI.
`

function parseArgs(argv) {
  const flags = { force: false, json: false, only: null, system: false }
  const rest = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--force') flags.force = true
    else if (arg === '--json') flags.json = true
    else if (arg === '--system') flags.system = true
    else if (arg === '--only') { flags.only = (argv[++i] ?? '').split(',').map(s => s.trim()).filter(Boolean) }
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
      source: source ? `${source.kind}: ${source.path}` : '本机缺少素材 / not available here',
    })
  }
  if (flags.json) return out(JSON.stringify({ skins: rows }, null, 2))
  out('皮肤 / Skins:')
  for (const row of rows) {
    out(`  ${row.available ? '✓' : '×'} ${row.id.padEnd(26)} ${row.name}`)
    out(`      ${row.origin} · ${row.bases} · ${row.source}`)
  }
  if (!rows.length) out('  (none)')
}

async function cmdSystem(filter, flags) {
  if (!isMac()) { err('只在 macOS 上可用 / macOS only'); process.exitCode = 1; return }
  const list = await listSystemWallpapers()
  const shown = filter ? list.filter(item => item.name.toLowerCase().includes(filter.toLowerCase())) : list
  if (flags.json) return out(JSON.stringify({ wallpapers: shown }, null, 2))
  out(`本机 macOS 壁纸 / macOS wallpapers on this Mac (${shown.length}):`)
  shown.forEach((item, index) => {
    const number = String(list.indexOf(item) + 1).padStart(3)
    out(`  ${number}. [${item.kind}] ${item.name}`)
    out(`       ${item.path}`)
  })
  out('')
  out('导入其中一张 / import one:  orca-skins import --system <序号或名字>')
}

async function cmdImport(target, flags) {
  if (!target) { err('缺少参数 / missing argument'); process.exitCode = 1; return }
  const result = flags.system
    ? await importSystemWallpaper(target)
    : await importFile(target)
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
  const result = await buildPlugin({ force: flags.force, only: flags.only, onProgress: line => out(`  ${line}`) })
  if (flags.json) return out(JSON.stringify({ outDir: result.outDir, themes: result.themes, skipped: result.skipped.map(s => ({ id: s.skin.id, reason: s.reason })) }, null, 2))
  out('')
  out(`✓ 插件目录 / plugin folder: ${result.outDir}`)
  out(`  主题 / themes: ${result.themes.length}`)
  for (const theme of result.themes) out(`    - ${theme.title}`)
  for (const item of result.skipped) out(`  ! 跳过 / skipped ${item.skin.id}: ${item.reason}`)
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

async function cmdStatus(flags) {
  const [ffmpeg, orca, skins, wallpapers, sources] = await Promise.all([
    findFfmpeg(), findOrca(), loadSkins(), listSystemWallpapers(), listSources(),
  ])
  const plugins = orca ? await listPlugins() : []
  const installed = plugins.find(plugin => plugin.pluginKey?.endsWith(`.${PLUGIN_ID}`)) ?? null
  const status = {
    platform: process.platform,
    ffmpeg,
    orca,
    home: paths.home,
    skins: skins.length,
    systemWallpapers: wallpapers.length,
    installed: installed ? { pluginKey: installed.pluginKey, version: installed.version, status: installed.status } : null,
    onlineSources: sources.length,
  }
  if (flags.json) return out(JSON.stringify(status, null, 2))
  out('环境自检 / status')
  out(`  平台 platform        ${status.platform}`)
  out(`  ffmpeg               ${ffmpeg ?? '× 未找到 not found (brew install ffmpeg)'}`)
  out(`  orca CLI             ${orca ?? '× 未找到 not found'}`)
  out(`  数据目录 data dir    ${status.home}`)
  out(`  皮肤 skins           ${status.skins}`)
  out(`  本机系统壁纸         ${status.systemWallpapers}`)
  out(`  已安装 installed     ${installed ? `${installed.pluginKey} v${installed.version} (${installed.status})` : '×'}`)
  out(`  在线皮肤源 sources   ${status.onlineSources} (本版预留 / reserved)`)
}

async function cmdSources(flags) {
  const sources = await listSources()
  if (flags.json) return out(JSON.stringify({ sources }, null, 2))
  if (!sources.length) {
    out('还没有配置在线皮肤源 / no online skin source configured.')
    out(`约定见 docs/registry.md；配置文件：${join(paths.home, 'sources.json')}`)
    return
  }
  for (const source of sources) out(`  ${source.name}  ${source.url}`)
  out('')
  out('本版本不下载在线皮肤 / this release does not download skins yet; see docs/registry.md')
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
    case 'import': return cmdImport(rest[0], flags)
    case 'remove': return cmdRemove(rest[0])
    case 'build': return void await cmdBuild(flags)
    case 'install': return cmdInstall(flags)
    case 'uninstall': return cmdUninstall()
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
