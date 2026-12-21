// Deriving a readable Orca theme from a wallpaper. Orca only requires
// `--background` and `--foreground`; it mixes every other token itself.
import { sampleColors } from './media.mjs'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function toHex([r, g, b]) {
  return `#${[r, g, b].map(channel => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0')).join('')}`
}

export function relativeLuminance([r, g, b]) {
  const channel = value => {
    const v = value / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function mix(a, b, amount) {
  return a.map((channel, index) => channel + (b[index] - channel) * amount)
}

export function saturate(color, amount) {
  const grey = (color[0] + color[1] + color[2]) / 3
  return color.map(channel => clamp(grey + (channel - grey) * amount, 0, 255))
}

/** Pick the most colourful sample so the accent does not come out grey. */
export function pickAccent(colors) {
  let best = colors[0] ?? [120, 140, 170]
  let bestScore = -1
  for (const color of colors) {
    const max = Math.max(...color)
    const min = Math.min(...color)
    const score = (max - min) * (1 - Math.abs(relativeLuminance(color) - 0.45))
    if (score > bestScore) { bestScore = score; best = color }
  }
  return best
}

export function averageColor(colors) {
  if (!colors.length) return [24, 30, 42]
  const sum = colors.reduce((acc, color) => [acc[0] + color[0], acc[1] + color[1], acc[2] + color[2]], [0, 0, 0])
  return sum.map(channel => channel / colors.length)
}

/**
 * Build theme tokens for one base from a wallpaper's colours. The background
 * is pulled well away from the foreground so text stays readable over the
 * image even at a low Background Opacity.
 */
export function tokensFromColors(colors, base) {
  const average = averageColor(colors)
  const accent = saturate(pickAccent(colors), 1.25)
  if (base === 'dark') {
    const background = mix(saturate(average, 0.8), [6, 9, 16], 0.82)
    const foreground = mix(saturate(average, 0.35), [238, 244, 255], 0.9)
    return {
      '--background': toHex(background),
      '--foreground': toHex(foreground),
      '--primary': toHex(mix(accent, [255, 255, 255], 0.22)),
      '--primary-foreground': toHex(mix(background, [0, 0, 0], 0.4)),
      '--ring': toHex(mix(accent, [255, 255, 255], 0.3)),
      '--text-link': toHex(mix(accent, [255, 255, 255], 0.45)),
    }
  }
  const background = mix(saturate(average, 0.55), [250, 251, 255], 0.86)
  const foreground = mix(saturate(average, 0.45), [16, 20, 28], 0.88)
  return {
    '--background': toHex(background),
    '--foreground': toHex(foreground),
    '--primary': toHex(mix(accent, [0, 0, 0], 0.22)),
    '--primary-foreground': toHex(mix(background, [255, 255, 255], 0.5)),
    '--ring': toHex(mix(accent, [0, 0, 0], 0.1)),
    '--text-link': toHex(mix(accent, [0, 0, 0], 0.35)),
  }
}

export async function deriveTokens(poster, base) {
  const colors = await sampleColors(poster, 4)
  return tokensFromColors(colors, base)
}
