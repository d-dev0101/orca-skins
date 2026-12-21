// Power profiles.
//
// Priority, and it is not negotiable anywhere in this codebase:
//   the wallpaper is the point; the interface effects are the garnish.
// When the two compete for the GPU, the glass degrades first, the wallpaper
// second. Nothing may raise idle CPU noticeably just to look clever.
//
// What we can actually control, and what we cannot:
//   * We control what gets encoded — resolution, frame rate, length, and
//     whether a theme carries a video at all. That is where most of the
//     power saving is won, because it is decided once and costs nothing later.
//   * Orca controls playback. Its renderer already pauses the background video
//     when the window loses focus or a modal is open, and shows the still
//     instead whenever the system asks for reduced motion. A theme cannot
//     change that, and does not need to.
//   * Nothing in Orca's plugin API can switch a theme at runtime
//     (`appearance.apply` publishes colours and refuses backgrounds), so
//     "drop to the still when the battery is low" is a profile you choose and
//     rebuild with, not something that can flip by itself.
import { cpus, arch, platform, totalmem } from 'node:os'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { paths } from './paths.mjs'
import { run } from './media.mjs'

export const PROFILES = Object.freeze({
  full: {
    id: 'full',
    label: { zh: '全效', en: 'Full' },
    note: { zh: '1080p 视频壁纸', en: '1080p moving wallpaper' },
    video: true,
    width: 1920,
    height: 1080,
    fps: 24,
    seconds: 30,
    budgetBytes: 7 * 1024 * 1024,
    preset: 'slow',
    glass: 'full',
  },
  eco: {
    id: 'eco',
    label: { zh: '省电', en: 'Eco' },
    note: { zh: '720p、更低帧率，玻璃效果退回纯色', en: '720p, lower frame rate, plain glass' },
    video: true,
    width: 1280,
    height: 720,
    fps: 20,
    seconds: 30,
    budgetBytes: 3 * 1024 * 1024,
    preset: 'medium',
    glass: 'plain',
  },
  still: {
    id: 'still',
    label: { zh: '静帧', en: 'Still' },
    note: { zh: '只用静态图，完全不解码视频', en: 'Still image only; nothing is decoded' },
    video: false,
    width: 1920,
    height: 1080,
    fps: 0,
    seconds: 0,
    budgetBytes: 0,
    preset: 'medium',
    glass: 'plain',
  },
})

// Never above this, in any profile. 24 is what we actually use: slow footage
// gains nothing visible above it and every frame costs a decode.
export const FPS_CEILING = 30

async function displayPixels() {
  if (platform() !== 'darwin') return null
  const { code, stdout } = await run('system_profiler', ['SPDisplaysDataType', '-json'], { timeout: 15_000 })
  if (code !== 0) return null
  try {
    const data = JSON.parse(stdout)
    let best = 0
    const walk = node => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node)) {
        if (/resolution/i.test(key) && typeof value === 'string') {
          const match = /(\d{3,5})\s*x\s*(\d{3,5})/.exec(value)
          if (match) best = Math.max(best, Number(match[1]) * Number(match[2]))
        } else walk(value)
      }
    }
    walk(data)
    return best || null
  } catch {
    return null
  }
}

async function onBattery() {
  if (platform() !== 'darwin') return { battery: false, lowPower: false }
  const power = await run('pmset', ['-g', 'batt'], { timeout: 8000 })
  const mode = await run('pmset', ['-g'], { timeout: 8000 })
  return {
    battery: /Battery Power/i.test(power.stdout),
    lowPower: /lowpowermode\s+1/i.test(mode.stdout),
  }
}

/** What this machine should default to, before the user picks anything. */
export async function detectProfile() {
  const cores = cpus()?.length ?? 4
  const appleSilicon = platform() === 'darwin' && arch() === 'arm64'
  const memoryGb = Math.round(totalmem() / 1024 ** 3)
  const [pixels, power] = await Promise.all([displayPixels(), onBattery()])

  const reasons = []
  let profile = 'full'
  if (power.lowPower) { profile = 'still'; reasons.push('macOS 低电量模式 / macOS Low Power Mode') }
  else if (cores <= 4) { profile = 'eco'; reasons.push(`仅 ${cores} 个核心 / only ${cores} cores`) }
  else if (memoryGb <= 8) { profile = 'eco'; reasons.push(`内存 ${memoryGb} GB / ${memoryGb} GB of memory`) }
  else if (!appleSilicon && platform() === 'darwin') { profile = 'eco'; reasons.push('Intel Mac') }
  else if (power.battery) { profile = 'eco'; reasons.push('正在用电池 / running on battery') }

  if (profile === 'full' && pixels && pixels <= 1920 * 1200) {
    reasons.push('屏幕不超过 1080p，视频按屏幕分辨率编码 / display is 1080p or less')
  }
  return { profile, cores, appleSilicon, memoryGb, pixels, ...power, reasons }
}

/**
 * Resolve the encoding settings for a build: the chosen profile, narrowed so we
 * never decode pixels the display cannot show.
 */
export async function resolveProfile(choice) {
  const detected = await detectProfile()
  const id = !choice || choice === 'auto' ? detected.profile : choice
  const base = PROFILES[id]
  if (!base) throw new Error(`unknown profile: ${choice} (full | eco | still | auto)`)
  const settings = { ...base, fps: Math.min(base.fps, FPS_CEILING) }
  if (detected.pixels && base.video) {
    // A 1080p panel gains nothing from a 1080p-wide source once it is letterboxed
    // under the UI, and a smaller frame is a cheaper decode on every single frame.
    const cap = Math.sqrt(detected.pixels) * 1.1
    if (settings.width > cap) {
      const ratio = settings.height / settings.width
      settings.width = Math.max(1280, Math.round(cap / 2) * 2)
      settings.height = Math.round((settings.width * ratio) / 2) * 2
    }
  }
  return { ...settings, auto: !choice || choice === 'auto', detected }
}

export async function readState() {
  try { return JSON.parse(await readFile(paths.state, 'utf8')) } catch { return {} }
}

export async function writeState(patch) {
  const state = { ...(await readState()), ...patch }
  await mkdir(paths.home, { recursive: true })
  await writeFile(paths.state, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  return state
}
