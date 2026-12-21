import test from 'node:test'
import assert from 'node:assert/strict'
import { fitBox } from '../src/media.mjs'
import { VIDEO_LIMITS } from '../src/constants.mjs'

test('fitBox keeps 4K inside Orca pixel budget', () => {
  const box = fitBox(3840, 2160)
  assert.ok(box.width * box.height <= VIDEO_LIMITS.maxPixels, `${box.width}x${box.height}`)
  assert.equal(box.width % 2, 0)
  assert.equal(box.height % 2, 0)
  assert.ok(Math.abs(box.width / box.height - 16 / 9) < 0.01)
})

test('fitBox respects the minimum frame size', () => {
  const box = fitBox(320, 180)
  assert.ok(box.width >= VIDEO_LIMITS.minWidth)
  assert.ok(box.height >= VIDEO_LIMITS.minHeight)
})

test('fitBox handles square wallpapers', () => {
  const box = fitBox(6016, 6016)
  assert.equal(box.width, box.height)
  assert.ok(box.width * box.height <= VIDEO_LIMITS.maxPixels)
})

test('fitBox falls back when the probe found no size', () => {
  const box = fitBox(null, null)
  assert.ok(box.width >= VIDEO_LIMITS.minWidth)
  assert.ok(box.width * box.height <= VIDEO_LIMITS.maxPixels)
})
