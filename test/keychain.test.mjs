import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYCHAIN_SAFE_ARGS, safeChromiumArgs, safeBrowserArgs } from '../src/engine.mjs'

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

// Chromium asks the OS keychain for the key it encrypts cookies and passwords
// with, and on macOS that prompts the person for their login password. It
// happened to this machine's owner, from a probe. Nothing here logs in or
// stores a cookie, so no launch has any reason to reach the keychain.
test('the safe arguments avoid the keychain and isolate the profile', () => {
  const args = safeChromiumArgs('/tmp/throwaway')
  assert.ok(args.includes('--password-store=basic'), 'must keep the key out of the OS keychain')
  assert.ok(args.includes('--use-mock-keychain'), 'must stop the request reaching macOS')
  assert.ok(args.includes('--user-data-dir=/tmp/throwaway'), 'must run in a throwaway profile')
  for (const flag of KEYCHAIN_SAFE_ARGS) assert.ok(args.includes(flag))
})

test('refuses to build arguments with no profile, rather than using the user\'s own', () => {
  assert.throws(() => safeChromiumArgs(null), /disposable --user-data-dir is required/)
  assert.throws(() => safeChromiumArgs(''), /disposable --user-data-dir is required/)
})

test('extra arguments are kept, and cannot drop the safe ones', () => {
  const args = safeChromiumArgs('/tmp/x', ['--enable-unsafe-webgpu', '--hide-scrollbars'])
  assert.ok(args.includes('--enable-unsafe-webgpu'))
  assert.ok(args.includes('--hide-scrollbars'))
  for (const flag of KEYCHAIN_SAFE_ARGS) assert.ok(args.includes(flag))
})

// The self-check: it is not enough that a helper exists, every place that
// starts a browser has to go through it. A new launch site added later without
// the flags would prompt the owner for their password again, so this reads the
// source and fails rather than trusting that nobody forgets.
test('every browser launch in src/ goes through the safe arguments', async () => {
  const offenders = []
  for (const name of await readdir(srcDir)) {
    if (!name.endsWith('.mjs')) continue
    const text = await readFile(join(srcDir, name), 'utf8')
    const launches = [
      ...text.matchAll(/chromium\.launch\(/g),
      ...text.matchAll(/--headless=new/g),
    ]
    if (launches.length === 0) continue
    if (!text.includes('safeChromiumArgs') && !text.includes('safeBrowserArgs')) {
      offenders.push(`${name} starts a browser without safeChromiumArgs`)
    }
  }
  assert.deepEqual(offenders, [], offenders.join('; '))
})

test('no source file hard-codes a launch into a real user profile', async () => {
  const offenders = []
  for (const name of await readdir(srcDir)) {
    if (!name.endsWith('.mjs')) continue
    const text = await readFile(join(srcDir, name), 'utf8')
    // A --user-data-dir that is not built from a temp path is suspect.
    for (const match of text.matchAll(/--user-data-dir=([^`'"\s]*)/g)) {
      const value = match[1]
      if (value.includes('Library/Application Support') || value.includes('.config/google-chrome')) {
        offenders.push(`${name}: ${value}`)
      }
    }
  }
  assert.deepEqual(offenders, [])
})

test('the playwright variant carries the same keychain flags', () => {
  const args = safeBrowserArgs(['--hide-scrollbars'])
  for (const flag of KEYCHAIN_SAFE_ARGS) assert.ok(args.includes(flag), `${flag} missing`)
  assert.ok(args.includes('--hide-scrollbars'))
  // playwright-core refuses this one; the profile goes to launchPersistentContext.
  assert.ok(!args.some(a => a.startsWith('--user-data-dir')), 'playwright rejects --user-data-dir in launch()')
})

test('a persistent context is given a profile directory', async () => {
  const text = await readFile(join(srcDir, 'bake.mjs'), 'utf8')
  assert.ok(text.includes('launchPersistentContext(profileDir'), 'the bake must pass its own throwaway profile')
})
