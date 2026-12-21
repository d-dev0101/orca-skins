import test from 'node:test'
import assert from 'node:assert/strict'
import { toHex, relativeLuminance, tokensFromColors, pickAccent } from '../src/theme.mjs'

const hexToRgb = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16))
const contrast = (a, b) => {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test('toHex clamps and pads', () => {
  assert.equal(toHex([0, 300, -4]), '#00ff00')
  assert.equal(toHex([1, 2, 3]), '#010203')
})

test('derived dark tokens stay readable', () => {
  for (const sample of [
    [[10, 40, 60], [20, 90, 120], [8, 20, 30], [60, 120, 150]],
    [[240, 230, 210], [250, 245, 240], [200, 190, 180], [255, 250, 245]],
    [[128, 128, 128], [130, 120, 140], [60, 60, 60], [200, 200, 200]],
  ]) {
    const tokens = tokensFromColors(sample, 'dark')
    const ratio = contrast(hexToRgb(tokens['--foreground']), hexToRgb(tokens['--background']))
    assert.ok(ratio >= 7, `dark contrast ${ratio.toFixed(2)} for ${JSON.stringify(sample)}`)
  }
})

test('derived light tokens stay readable', () => {
  for (const sample of [
    [[10, 40, 60], [20, 90, 120], [8, 20, 30], [60, 120, 150]],
    [[240, 230, 210], [250, 245, 240], [200, 190, 180], [255, 250, 245]],
  ]) {
    const tokens = tokensFromColors(sample, 'light')
    const ratio = contrast(hexToRgb(tokens['--foreground']), hexToRgb(tokens['--background']))
    assert.ok(ratio >= 7, `light contrast ${ratio.toFixed(2)}`)
  }
})

test('every derived token is a hex colour Orca accepts', () => {
  const tokens = tokensFromColors([[12, 80, 140], [200, 60, 20]], 'dark')
  for (const [key, value] of Object.entries(tokens)) {
    assert.match(key, /^--[a-z-]+$/)
    assert.match(value, /^#[0-9a-f]{6}$/, `${key}=${value}`)
  }
  assert.ok(tokens['--background'])
  assert.ok(tokens['--foreground'])
})

test('pickAccent prefers the most colourful sample', () => {
  const accent = pickAccent([[128, 128, 128], [20, 160, 200], [130, 130, 132]])
  assert.deepEqual(accent, [20, 160, 200])
})
