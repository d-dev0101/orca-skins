import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { repoRoot } from '../src/paths.mjs'

const cli = join(repoRoot, 'bin/orca-skins.mjs')
const sandbox = join(repoRoot, '.tmp-cli-test-home')

function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ORCA_SKINS_HOME: sandbox },
  })
}

test('every way of asking for help prints usage and exits 0', () => {
  for (const args of [[], ['help'], ['-h'], ['--help'], ['list', '--help']]) {
    const result = run(...args)
    assert.equal(result.status, 0, `exit code for ${JSON.stringify(args)}`)
    assert.match(result.stdout, /orca-skins list/, `usage for ${JSON.stringify(args)}`)
  }
})

test('an unknown command fails loudly', () => {
  const result = run('definitely-not-a-command')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /unknown command/)
})

test('list works with an empty home', () => {
  const result = run('list', '--json')
  assert.equal(result.status, 0)
  const parsed = JSON.parse(result.stdout)
  assert.ok(Array.isArray(parsed.skins))
  assert.ok(parsed.skins.some(skin => skin.id === 'open-sea'), 'ships the Open Sea skin')
})

test('import refuses a file that is not there', () => {
  const result = run('import', '/definitely/not/here.mp4')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /file not found/)
})
