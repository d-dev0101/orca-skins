import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assertFitsOrca } from '../src/build.mjs'
import { PLUGIN_LIMITS } from '../src/constants.mjs'

// Orca refuses an oversized plugin with only a byte count, naming no skin. A
// build that silently produces one wastes an encode and then fails at install
// with nothing actionable, which is what happened once a ninth skin was added.
const make = async (sizes) => {
  const dir = join(tmpdir(), `orca-skins-size-${Math.random().toString(36).slice(2)}`)
  for (const [id, bytes] of Object.entries(sizes)) {
    await mkdir(join(dir, 'media', id), { recursive: true })
    await writeFile(join(dir, 'media', id, 'loop.mp4'), Buffer.alloc(bytes))
  }
  return dir
}

test('a build that fits passes and reports its size', async () => {
  const dir = await make({ a: 1024 * 1024, b: 1024 * 1024 })
  try {
    const result = await assertFitsOrca(dir)
    assert.equal(result.fits, true)
    assert.equal(result.bytes, 2 * 1024 * 1024)
    assert.equal(result.perSkin.length, 2)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('an oversized build fails naming the largest skins, not just the byte count', async () => {
  const big = Math.ceil(PLUGIN_LIMITS.maxBytes / 2)
  const dir = await make({ huge: big, alsohuge: big, small: 1024 })
  try {
    await assert.rejects(() => assertFitsOrca(dir), (error) => {
      assert.match(error.message, /will not fit in Orca/)
      assert.match(error.message, /huge/, 'must name the skin to drop')
      assert.match(error.message, /50\.0 MB/, 'must state the limit')
      return true
    })
  } finally { await rm(dir, { recursive: true, force: true }) }
})
