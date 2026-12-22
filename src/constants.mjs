// Limits Orca enforces on a theme's `background`, read out of the Orca app's
// own theme schema (Orca 1.4.317). Keep these in sync with `docs/orca-notes.md`.
export const VIDEO_LIMITS = Object.freeze({
  codecs: ['h264', 'vp9', 'av1'],
  maxBytes: 8 * 1024 * 1024,
  maxDurationMs: 60_000,
  minWidth: 640,
  minHeight: 360,
  maxPixels: 2_304_000,
  audio: false,
})

// What we actually aim for: comfortably inside every limit, and cheap to decode.
export const VIDEO_TARGET = Object.freeze({
  width: 1920,
  height: 1080,
  fps: 24,
  seconds: 30,
  // Leave headroom so a bitrate overshoot still fits in Orca's 8 MiB ceiling.
  budgetBytes: 6 * 1024 * 1024,
})

export const POSTER_TARGET = Object.freeze({
  width: 1920,
  quality: 82,
})

export const PLUGIN_ID = 'wallpaper-skins'
export const PLUGIN_NAME = 'Orca Skins · 动态壁纸'
// `background.videoPath` needs a recent Orca; themes themselves need >= 1.4.245.
export const ENGINES_ORCA = '>=1.4.300'

/**
 * What Orca will accept as one plugin. Exceeding either is not a warning: the
 * install is refused outright, and the message it gives ("plugin exceeds the
 * 52428800-byte limit") does not say which skin to drop.
 */
export const PLUGIN_LIMITS = { maxBytes: 50 * 1024 * 1024, maxFiles: 2000 }
