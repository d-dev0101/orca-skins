// Talking to the Orca CLI.
import { run } from './media.mjs'
import { existsSync } from 'node:fs'

const CANDIDATES = [
  process.env.ORCA_SKINS_ORCA_BIN,
  'orca',
  '/Applications/Orca.app/Contents/Resources/bin/orca',
  `${process.env.HOME ?? ''}/Applications/Orca.app/Contents/Resources/bin/orca`,
].filter(Boolean)

let cached

export async function findOrca() {
  if (cached !== undefined) return cached
  for (const candidate of CANDIDATES) {
    if (candidate.startsWith('/') && !existsSync(candidate)) continue
    const { code } = await run(candidate, ['--help'])
    if (code === 0) { cached = candidate; return candidate }
  }
  cached = null
  return null
}

export async function requireOrca() {
  const orca = await findOrca()
  if (!orca) throw new Error('Orca CLI not found. Open Orca once, or set ORCA_SKINS_ORCA_BIN.\n未找到 orca 命令，请先启动一次 Orca，或设置 ORCA_SKINS_ORCA_BIN。')
  return orca
}

async function json(args) {
  const orca = await requireOrca()
  const { code, stdout, stderr } = await run(orca, [...args, '--json'])
  let parsed = null
  try { parsed = JSON.parse(stdout) } catch { /* not JSON */ }
  return { code, parsed, stdout, stderr }
}

export async function validatePlugin(dir) {
  return json(['plugin', 'validate', dir])
}

export async function installPlugin(dir) {
  return json(['plugin', 'install', dir])
}

export async function uninstallPlugin(key) {
  return json(['plugin', 'uninstall', key])
}

export async function listPlugins() {
  const { parsed } = await json(['plugin', 'list'])
  return parsed?.result?.plugins ?? []
}

export async function pluginSystemOn() {
  return json(['plugin', 'system', 'on'])
}
