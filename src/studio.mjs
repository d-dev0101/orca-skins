// Assembling the studio plugin.
//
// A plugin may only load files inside its own folder, so the worker cannot
// import this repository's `src/`. The studio folder is therefore assembled:
// `plugin/` is copied as it is and `src/*.mjs` lands in `worker/lib/`, which
// keeps one copy of the logic in the repository and one at install time.
import { cp, mkdir, readdir, rm, writeFile, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { paths, repoRoot } from './paths.mjs'
import { exists } from './skins.mjs'

export const STUDIO_ID = 'skin-studio'

export function studioDir() {
  return join(paths.home, 'studio')
}

export async function buildStudio(options = {}) {
  const out = options.outDir ?? studioDir()
  const source = join(repoRoot, 'plugin')
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await cp(source, out, { recursive: true })

  // The copied library sits at worker/lib, so `repoRoot` resolves to
  // worker/ and `repoSkinsDir` to worker/skins. Copying the built-in skins
  // there is what makes the studio self-contained: it keeps working if the
  // checkout moves or goes away.
  await cp(join(repoRoot, 'skins'), join(out, 'worker', 'skins'), { recursive: true })

  const lib = join(out, 'worker', 'lib')
  await mkdir(lib, { recursive: true })
  const copied = []
  for (const name of await readdir(join(repoRoot, 'src'))) {
    if (!name.endsWith('.mjs')) continue
    await cp(join(repoRoot, 'src', name), join(lib, name))
    copied.push(name)
  }
  // The render driver. An Orca plugin may only load files inside itself, so a
  // bake cannot reach the repository's node_modules — it travels in the bundle.
  // This is the driver only: no browser ships here and none is downloaded, it
  // drives a Chromium already on the machine. ~16 MB against Orca's 50 MB cap.
  const driver = join(repoRoot, 'node_modules', 'playwright-core')
  const vendor = join(out, 'worker', 'vendor', 'playwright-core')
  if (await exists(driver)) {
    await mkdir(dirname(vendor), { recursive: true })
    await cp(driver, vendor, { recursive: true })
    copied.push('vendor/playwright-core')
  }

  await writeFile(join(lib, 'README.md'),
    '# 自动复制，不要手改 / Copied, do not edit\n\n' +
    '这些文件由 `orca-skins studio build` 从仓库的 `src/` 复制过来。' +
    'Orca 的插件只能加载自己目录里的文件，所以 worker 不能直接 import 仓库的 `src/`。\n\n' +
    'These are copied from the repository\'s `src/` by `orca-skins studio build`. ' +
    'An Orca plugin may only load files inside itself, so the worker cannot import `src/` directly.\n',
    'utf8')

  const manifest = JSON.parse(await readFile(join(out, 'orca-plugin.json'), 'utf8'))
  if (options.version) {
    manifest.version = options.version
    await writeFile(join(out, 'orca-plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  }
  return { outDir: out, manifest, lib: copied }
}
