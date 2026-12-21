import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { repoRoot } from '../src/paths.mjs'

const promptsDir = join(repoRoot, 'prompts')

test('every scene prompt is specified, not described', async () => {
  const files = (await readdir(promptsDir)).filter(name => name.endsWith('.md') && name !== 'README.md')
  assert.ok(files.length >= 2, 'at least the ocean and one new scene are specified')
  for (const name of files) {
    const text = await readFile(join(promptsDir, name), 'utf8')
    // The method is what makes these work: pinned numbers, a pinned three.js,
    // the full control list, and a checklist somebody can tick. A prompt that
    // has drifted back into adjectives has stopped being a specification.
    assert.match(text, /three@0\.178\.0/, `${name} pins the three.js version`)
    assert.match(text, /验收清单/, `${name} has an acceptance checklist`)
    assert.match(text, /hash2|hash|噪声/, `${name} specifies its noise`)
    assert.match(text, /FPS/, `${name} lists the FPS readout`)
    const numbers = text.match(/-?\d+\.\d+/g) ?? []
    assert.ok(numbers.length >= 40, `${name} has only ${numbers.length} explicit constants; that is a description, not a specification`)
  }
})

test('the prompts index points at files that exist', async () => {
  const index = await readFile(join(promptsDir, 'README.md'), 'utf8')
  const links = [...index.matchAll(/\]\(([^)#]+\.md)\)/g)].map(match => match[1])
  const present = new Set(await readdir(promptsDir))
  for (const link of links) {
    if (link.startsWith('..') || link.startsWith('http')) continue
    assert.ok(present.has(link), `prompts/README.md links ${link}, which is missing`)
  }
})
