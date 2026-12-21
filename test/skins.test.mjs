import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { repoSkinsDir } from '../src/paths.mjs'
import { resolveCandidates } from '../src/macos.mjs'
import { slugify } from '../src/import.mjs'

test('every built-in skin definition is well formed', async () => {
  const dirs = (await readdir(repoSkinsDir, { withFileTypes: true })).filter(entry => entry.isDirectory())
  assert.ok(dirs.length >= 3, 'three built-in skins ship with the repository')
  for (const dir of dirs) {
    const skin = JSON.parse(await readFile(join(repoSkinsDir, dir.name, 'skin.json'), 'utf8'))
    assert.equal(skin.id, dir.name, `${dir.name} id matches its folder`)
    assert.ok(skin.name?.zh && skin.name?.en, `${dir.name} is named in both languages`)
    assert.ok(Array.isArray(skin.bases) && skin.bases.length, `${dir.name} declares bases`)
    for (const base of skin.bases) assert.ok(['dark', 'light'].includes(base))
    assert.ok(skin.background.opacity > 0 && skin.background.opacity <= 1)
    assert.ok(['cover', 'contain', 'tile'].includes(skin.background.size))
    assert.ok(['center', 'top', 'bottom', 'left', 'right'].includes(skin.background.position))
    assert.ok(['bundled', 'macos', 'local', 'remote'].includes(skin.source.kind))
    if (skin.source.kind === 'macos') {
      assert.ok(skin.source.candidates.length >= 2, `${dir.name} needs fallbacks`)
      assert.ok(skin.credit, `${dir.name} must credit Apple`)
    }
  }
})

test('no macOS media is committed to the repository', async () => {
  // The macOS skins are recipes. The only art allowed beside them is the
  // placeholder thumbnail we drew ourselves; never an Apple wallpaper frame.
  const allowed = new Set(['skin.json', 'preview.svg'])
  const media = /\.(mp4|mov|webm|m4v|heic|heif|png|jpe?g|webp|gif|avif|tiff?)$/i
  for (const dir of ['macos-sonoma-graphic', 'macos-aerial']) {
    const files = await readdir(join(repoSkinsDir, dir))
    for (const file of files) {
      assert.ok(allowed.has(file), `${dir}/${file} must not be committed`)
      assert.ok(!media.test(file), `${dir}/${file} looks like wallpaper media`)
    }
    const svg = await readFile(join(repoSkinsDir, dir, 'preview.svg'), 'utf8')
    assert.ok(svg.startsWith('<svg'), `${dir} placeholder is a vector we drew`)
    assert.ok(!/<image\b/i.test(svg), `${dir} placeholder embeds no bitmap`)
    assert.ok(!/base64/i.test(svg), `${dir} placeholder embeds no data URI`)
  }
})

test('every bundled clip is ours and fits Orca', async () => {
  // Only media we have the right to redistribute may be committed, and each
  // clip has to be inside Orca's 8 MiB ceiling before anyone installs it.
  const { stat } = await import('node:fs/promises')
  for (const dir of ['open-sea', 'aurora']) {
    const skin = JSON.parse(await readFile(join(repoSkinsDir, dir, 'skin.json'), 'utf8'))
    assert.equal(skin.source.kind, 'bundled', `${dir} ships its own media`)
    assert.equal(skin.license, 'MIT', `${dir} must be ours to redistribute`)
    assert.ok(skin.credit, `${dir} records where its media came from`)
    const clip = join(repoSkinsDir, dir, skin.source.video)
    const info = await stat(clip)
    assert.ok(info.size <= 8 * 1024 * 1024, `${dir} clip is ${info.size} bytes, over Orca's ceiling`)
    assert.ok(!/idleassetsd|Desktop Pictures|sylvan/i.test(JSON.stringify(skin)),
      `${dir} must not be sourced from Apple`)
  }
})

test('macOS recipes declare their placeholder thumbnail', async () => {
  for (const dir of ['macos-sonoma-graphic', 'macos-aerial']) {
    const skin = JSON.parse(await readFile(join(repoSkinsDir, dir, 'skin.json'), 'utf8'))
    assert.equal(skin.preview, 'preview.svg')
    assert.ok(skin.previewNote)
  }
})

test('resolveCandidates matches by id, name and prefix', async () => {
  const catalog = [
    { kind: 'aerial', id: 'aerial:ABC', name: 'Palau Jellies', path: '/tmp/a.mov' },
    { kind: 'system-video', id: 'system-video:Sonoma/x.mov', name: 'Sonoma Graphic', path: '/tmp/b.mov' },
  ]
  assert.equal((await resolveCandidates(['aerial:ABC'], catalog)).path, '/tmp/a.mov')
  assert.equal((await resolveCandidates(['sonoma graphic'], catalog)).path, '/tmp/b.mov')
  assert.equal((await resolveCandidates(['aerial:'], catalog)).path, '/tmp/a.mov')
  assert.equal(await resolveCandidates(['nothing-here'], catalog), null)
  assert.equal((await resolveCandidates(['/does/not/exist', 'aerial:ABC'], catalog)).path, '/tmp/a.mov')
})

test('slugify makes safe skin ids', () => {
  assert.equal(slugify('Cathedral Canyon, Lake Powell, Utah'), 'cathedral-canyon-lake-powell-utah')
  assert.equal(slugify('  ???  '), 'skin')
  assert.equal(slugify('Sonoma Graphic Dark Landscape'), 'sonoma-graphic-dark-landscape')
})
