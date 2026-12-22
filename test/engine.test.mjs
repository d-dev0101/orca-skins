import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chooseEngine, ENGINE_RANK, ENGINE_BAKE_MINUTES } from '../src/engine.mjs'

// A fixed cast, so these assert the preference policy rather than whatever
// happens to be installed on the machine running the tests.
const CHROME = { id: 'chrome', kind: 'browser', name: 'Google Chrome', webgpu: true }
const EDGE = { id: 'edge', kind: 'browser', name: 'Microsoft Edge', webgpu: true }
const ORCA = { id: 'orca', kind: 'orca', name: "Orca's own browser", webgpu: true }
const PW_MISSING = { id: 'playwright-missing', kind: 'playwright', name: 'PW', webgpu: null, installSizeMb: 400 }

const pick = async (engines, opts = {}) => chooseEngine({ engines, prefer: null, ...opts })

test('an installed browser beats Orca, which beats Playwright', () => {
  assert.ok(ENGINE_RANK.browser < ENGINE_RANK.orca)
  assert.ok(ENGINE_RANK.orca < ENGINE_RANK.playwright)
})

test('prefers a locally installed browser when there is one', async () => {
  const { chosen } = await pick([ORCA, PW_MISSING, CHROME])
  assert.equal(chosen.id, 'chrome')
})

test('falls back to Orca silently when no browser is installed', async () => {
  const { chosen, overrideIgnored } = await pick([ORCA, PW_MISSING])
  assert.equal(chosen.id, 'orca')
  assert.equal(overrideIgnored, null)
})

test('never picks an engine that would need a download', async () => {
  const { chosen } = await pick([ORCA, CHROME, PW_MISSING])
  assert.notEqual(chosen.kind, 'playwright')
  assert.equal(chosen.installSizeMb ?? 0, 0)
})

test('an engine that failed the WebGPU probe is not a candidate', async () => {
  const { chosen } = await pick([{ ...CHROME, webgpu: false }, ORCA])
  assert.equal(chosen.id, 'orca')
})

test('returns null rather than throwing when nothing can render', async () => {
  const { chosen } = await pick([{ ...CHROME, webgpu: false }, { ...ORCA, webgpu: false }])
  assert.equal(chosen, null)
})

test('prefer pins a usable engine by id and by kind', async () => {
  assert.equal((await pick([CHROME, ORCA], { prefer: 'orca' })).chosen.id, 'orca')
  assert.equal((await pick([CHROME, ORCA], { prefer: 'browser' })).chosen.id, 'chrome')
})

test('an unusable prefer falls back and says so instead of failing', async () => {
  const { chosen, overrideIgnored } = await pick([CHROME, ORCA, PW_MISSING], { prefer: 'playwright' })
  assert.equal(chosen.id, 'chrome')
  assert.equal(overrideIgnored, 'playwright')
})

test('ties inside one rank keep discovery order', async () => {
  const { chosen } = await pick([CHROME, EDGE, ORCA])
  assert.equal(chosen.id, 'chrome')
})

test('every rank has a bake estimate, and Orca is the slow one', () => {
  for (const kind of Object.keys(ENGINE_RANK)) assert.ok(ENGINE_BAKE_MINUTES[kind], `${kind} has no estimate`)
  assert.ok(ENGINE_BAKE_MINUTES.orca.minutes > ENGINE_BAKE_MINUTES.browser.minutes)
  assert.equal(ENGINE_BAKE_MINUTES.orca.measured, true)
})

test('an inconclusive probe is retried once; a real "no" is not', async () => {
  const { probeReliably } = await import('../src/engine.mjs')

  let calls = 0
  const flaky = () => { calls++; return calls === 1 ? { webgpu: false, raw: 'timed out' } : { webgpu: true, detail: 'ok' } }
  const recovered = await probeReliably(flaky)
  assert.equal(recovered.webgpu, true)
  assert.equal(calls, 2)

  calls = 0
  const definite = () => { calls++; return { webgpu: false, detail: 'no adapter' } }
  const stayed = await probeReliably(definite)
  assert.equal(stayed.webgpu, false)
  assert.equal(calls, 1, 'a definite answer must not cost a second probe')

  calls = 0
  const throws = () => { calls++; throw new Error('spawn failed') }
  const caught = await probeReliably(throws)
  assert.equal(caught.webgpu, false)
  assert.equal(calls, 2)
  assert.equal(caught.retried, true)
})

test('says so when it had to fall back off the preferred kind', async () => {
  const CHROME_BROKEN = { ...CHROME, webgpu: false }
  const fell = await pick([CHROME_BROKEN, ORCA])
  assert.equal(fell.chosen.id, 'orca')
  assert.match(fell.fellBack.reason, /could not answer the WebGPU probe/)

  const none = await pick([ORCA])
  assert.match(none.fellBack.reason, /no Chromium browser is installed/)

  const fine = await pick([CHROME, ORCA])
  assert.equal(fine.fellBack, null, 'being on the preferred engine is not a fallback')
})
