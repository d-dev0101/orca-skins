import { homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const repoSkinsDir = join(repoRoot, 'skins')

/** Everything generated on the user's machine lives here, never in the repo. */
export function homeDir() {
  return process.env.ORCA_SKINS_HOME
    ? resolve(process.env.ORCA_SKINS_HOME)
    : join(homedir(), '.orca-skins')
}

export const paths = {
  get home() { return homeDir() },
  /** User-imported and locally materialised skins. */
  get skins() { return join(homeDir(), 'skins') },
  /** The Orca plugin folder we generate and hand to `orca plugin install`. */
  get plugin() { return join(homeDir(), 'plugin') },
  get cache() { return join(homeDir(), 'cache') },
  get state() { return join(homeDir(), 'state.json') },
}
