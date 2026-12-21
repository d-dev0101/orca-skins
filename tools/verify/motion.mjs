// How fast does a clip actually move?
//
// The brief is "no more than 1–2% of screen width per second". Measuring that
// honestly is harder than it looks:
//
//   * Plain block matching on a smooth gradient is ill-conditioned. The cost
//     surface is nearly flat, so the arg-min is noise, and a wallpaper that
//     barely changes can score as the fastest in the set.
//   * Translation-only search reports exactly 0 for a slow push-in or a
//     rotation, which reads as "very slow" when it means "not measured".
//
// So this measures two things and says which one it trusts:
//
//   1. Global translation by phase correlation (FFT), which is robust on low
//     contrast and gives a sub-pixel peak plus a confidence from the peak's
//     sharpness. Low confidence is reported as "no measurable translation",
//     never as zero.
//   2. Local motion on a grid of blocks, whose median magnitude also catches
//     zoom and rotation, where every block moves but the global shift is zero.
//
// Both come back as a percentage of frame width per second.

/** In-place iterative radix-2 FFT over interleaved re/im arrays. */
function fft(re, im, inverse) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (inverse ? 2 : -2) * Math.PI / len
    const wRe = Math.cos(angle)
    const wIm = Math.sin(angle)
    for (let i = 0; i < n; i += len) {
      let curRe = 1
      let curIm = 0
      for (let k = 0; k < len / 2; k += 1) {
        const uRe = re[i + k]
        const uIm = im[i + k]
        const vRe = re[i + k + len / 2] * curRe - im[i + k + len / 2] * curIm
        const vIm = re[i + k + len / 2] * curIm + im[i + k + len / 2] * curRe
        re[i + k] = uRe + vRe
        im[i + k] = uIm + vIm
        re[i + k + len / 2] = uRe - vRe
        im[i + k + len / 2] = uIm - vIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe
        curRe = nextRe
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i += 1) { re[i] /= n; im[i] /= n }
}

function fft2(re, im, size, inverse) {
  const rowRe = new Float64Array(size)
  const rowIm = new Float64Array(size)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) { rowRe[x] = re[y * size + x]; rowIm[x] = im[y * size + x] }
    fft(rowRe, rowIm, inverse)
    for (let x = 0; x < size; x += 1) { re[y * size + x] = rowRe[x]; im[y * size + x] = rowIm[x] }
  }
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) { rowRe[y] = re[y * size + x]; rowIm[y] = im[y * size + x] }
    fft(rowRe, rowIm, inverse)
    for (let y = 0; y < size; y += 1) { re[y * size + x] = rowRe[y]; im[y * size + x] = rowIm[y] }
  }
}

/** Hann window in both axes: without it the frame edges dominate the peak. */
function windowed(frame, size) {
  const out = new Float64Array(size * size)
  for (let y = 0; y < size; y += 1) {
    const wy = 0.5 - 0.5 * Math.cos((2 * Math.PI * y) / (size - 1))
    for (let x = 0; x < size; x += 1) {
      const wx = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / (size - 1))
      out[y * size + x] = frame[y * size + x] * wx * wy
    }
  }
  return out
}

/** Parabolic sub-pixel refinement around an integer peak. */
function refine(before, peak, after) {
  const denominator = before - 2 * peak + after
  if (Math.abs(denominator) < 1e-9) return 0
  const delta = (0.5 * (before - after)) / denominator
  return Math.abs(delta) <= 1 ? delta : 0
}

/**
 * Global translation between two grayscale frames of `size`x`size`.
 * Returns pixels, plus a confidence: the correlation peak divided by the mean
 * of the surface. A flat surface means the answer is not trustworthy.
 */
export function phaseCorrelate(a, b, size) {
  const aRe = windowed(a, size)
  const aIm = new Float64Array(size * size)
  const bRe = windowed(b, size)
  const bIm = new Float64Array(size * size)
  fft2(aRe, aIm, size, false)
  fft2(bRe, bIm, size, false)

  const re = new Float64Array(size * size)
  const im = new Float64Array(size * size)
  for (let i = 0; i < re.length; i += 1) {
    // Cross-power spectrum of a against b, normalised to unit magnitude.
    const cRe = aRe[i] * bRe[i] + aIm[i] * bIm[i]
    const cIm = aIm[i] * bRe[i] - aRe[i] * bIm[i]
    const magnitude = Math.hypot(cRe, cIm) || 1e-12
    re[i] = cRe / magnitude
    im[i] = cIm / magnitude
  }
  fft2(re, im, size, true)

  let peak = -Infinity
  let peakX = 0
  let peakY = 0
  let total = 0
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = re[y * size + x]
      total += Math.abs(value)
      if (value > peak) { peak = value; peakX = x; peakY = y }
    }
  }
  const mean = total / (size * size)

  // Periodic content — a banded gradient, a tiled texture — produces several
  // peaks of similar height, and the tallest one is not necessarily the true
  // shift. A sharp peak is not the same as an unambiguous one, so look for a
  // rival far enough away to be a different answer.
  let rival = 0
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const wrapped = (value) => (value > size / 2 ? value - size : value)
      const distance = Math.hypot(wrapped(((x - peakX) + size) % size), wrapped(((y - peakY) + size) % size))
      if (distance < 4) continue
      const value = re[y * size + x]
      if (value > rival) rival = value
    }
  }
  const ambiguity = peak > 0 ? rival / peak : 1

  const at = (x, y) => re[((y + size) % size) * size + ((x + size) % size)]
  const dx = peakX + refine(at(peakX - 1, peakY), peak, at(peakX + 1, peakY))
  const dy = peakY + refine(at(peakX, peakY - 1), peak, at(peakX, peakY + 1))
  // The peak wraps: a shift past half the frame is the negative shift.
  const wrap = value => (value > size / 2 ? value - size : value)
  return { dx: wrap(dx), dy: wrap(dy), confidence: mean > 0 ? peak / mean : 0, ambiguity }
}

/** Mean absolute difference of b shifted by (dx, dy) against a, over a block. */
function blockCost(a, b, size, x0, y0, blockSize, dx, dy) {
  let total = 0
  let count = 0
  for (let y = y0; y < y0 + blockSize; y += 1) {
    const sy = y + dy
    if (sy < 0 || sy >= size) continue
    for (let x = x0; x < x0 + blockSize; x += 1) {
      const sx = x + dx
      if (sx < 0 || sx >= size) continue
      total += Math.abs(a[y * size + x] - b[sy * size + sx])
      count += 1
    }
  }
  return count ? total / count : Infinity
}

/**
 * Median block displacement. Unlike the global shift this still reports motion
 * when the frame is zooming or rotating, because every block moves even though
 * the average is zero. Blocks with too little contrast are skipped.
 */
export function gridMotion(a, b, size, { blocks = 5, range = 12, minContrast = 2.5 } = {}) {
  const blockSize = Math.floor(size / (blocks + 1))
  const magnitudes = []
  for (let by = 0; by < blocks; by += 1) {
    for (let bx = 0; bx < blocks; bx += 1) {
      const x0 = Math.round(((bx + 0.5) * (size - blockSize)) / blocks)
      const y0 = Math.round(((by + 0.5) * (size - blockSize)) / blocks)
      let min = 255
      let max = 0
      for (let y = y0; y < y0 + blockSize; y += 1) {
        for (let x = x0; x < x0 + blockSize; x += 1) {
          const value = a[y * size + x]
          if (value < min) min = value
          if (value > max) max = value
        }
      }
      if (max - min < minContrast) continue
      let best = { cost: Infinity, dx: 0, dy: 0 }
      for (let dy = -range; dy <= range; dy += 1) {
        for (let dx = -range; dx <= range; dx += 1) {
          const cost = blockCost(a, b, size, x0, y0, blockSize, dx, dy)
          if (cost < best.cost) best = { cost, dx, dy }
        }
      }
      magnitudes.push(Math.hypot(best.dx, best.dy))
    }
  }
  if (!magnitudes.length) return { median: null, blocks: 0 }
  magnitudes.sort((first, second) => first - second)
  return { median: magnitudes[Math.floor(magnitudes.length / 2)], blocks: magnitudes.length }
}

// A peak this much above the mean of the correlation surface is a real answer.
// Calibrated: a textured pan scores 440+, a featureless gradient pan scores
// about 10 and is wrong by 6x, so the floor sits well above it.
export const CONFIDENCE_FLOOR = 40

// A rival peak more than this fraction of the main one means the shift is not
// uniquely determined; the honest answer is then "not measurable".
export const AMBIGUITY_CEILING = 0.55
