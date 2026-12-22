import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderPageUrl, resolveBakeEngine } from '../src/bake.mjs'

// Regression guard for a bug that was invisible: the ocean engine reads its
// settings with `new URLSearchParams(location.search)`, so anything passed
// only on the module URL is ignored and every render silently comes out at the
// defaults. SEA STATE and TIME OF DAY were accepted and written into the
// manifest while having no effect on a single pixel.
test('settings go on the page URL, where the engine reads them', () => {
  const url = new URL(renderPageUrl(4321, { sea: '72', time: '12' }))
  assert.equal(url.searchParams.get('sea'), '72')
  assert.equal(url.searchParams.get('t'), '12')
  assert.equal(url.searchParams.get('skin'), '1')
  assert.equal(url.searchParams.get('auto'), '0', 'auto must be off or the engine cycles its own time of day')
  assert.equal(url.port, '4321')
  assert.equal(url.hostname, '127.0.0.1', 'WebGPU needs a trustworthy origin; this is one and about:blank is not')
})

test('a string engine is taken as a binary path', async () => {
  const engine = await resolveBakeEngine('/somewhere/Chromium')
  assert.equal(engine.path, '/somewhere/Chromium')
})

test('refuses to bake with Orca rather than letting playwright ask for a download', async () => {
  await assert.rejects(
    () => resolveBakeEngine({ kind: 'orca', name: "Orca's own browser", path: 'orca' }),
    /cannot be launched as a Chromium binary/,
  )
})

test('says there is nothing to bake with rather than running detection blind', async () => {
  await assert.rejects(
    () => resolveBakeEngine(null, { engines: [{ id: 'chrome', kind: 'browser', name: 'Chrome', webgpu: false }] }),
    /nothing to bake with/,
  )
})

test('an engine with no binary is refused', async () => {
  await assert.rejects(
    () => resolveBakeEngine({ kind: 'browser', name: 'Ghost', path: null }),
    /no binary to launch/,
  )
})
