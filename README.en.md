<div align="center">

# Orca Skins · Dynamic wallpapers

**Give Orca a wallpaper that moves.**
Open Sea · macOS system wallpapers · any image or video of your own

[简体中文](README.md) · English

[![license](https://img.shields.io/badge/license-MIT-138b8b)](LICENSE)

</div>

---

## What this is

[Orca](https://orca.dev) themes already support a **moving wallpaper**: a theme file
can carry a still image and a looping video, and the renderer paints the video
under the whole interface. Nobody had shipped a skin pack for it.

`orca-skins` is that skin pack: a CLI that transcodes wallpapers into what Orca
accepts, generates a plain Orca plugin, and installs it. After that the skins
appear in **Orca → Settings → Appearance → Theme** and switch like any theme.

The project merges two existing ones:

| Source | What it contributes |
| --- | --- |
| [open-sea-skin](https://github.com/d-dev0101/open-sea-skin) | The "Open Sea" realtime WebGPU ocean (MIT). `tools/ocean/render.mjs` renders it offline into a looping clip. |
| [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | The manifest, build and documentation conventions that the Harness skin plugin established, carried over to Orca's plugin system. |

See [Credits](#credits).

## What it looks like

![The Open Sea skin looping under a simulated Orca interface, dark, with a SIMULATED UI badge](docs/mockups/open-sea-dark-mockup.png)

**This is a mockup, not a screenshot of Orca.** The wallpaper is real — the `loop.mp4`
that was actually built, decoded by Chromium under the exact CSS Orca 1.4.317's renderer
applies — but the window around it is drawn by `tools/preview/preview.mjs` to show how
the wallpaper reads behind a working window. The rule is in
[docs/mockups](docs/mockups/README.md): mockups are suffixed `-mockup` and badged; only
real captures go in [docs/screenshots](docs/screenshots/README.md).
No image of a macOS system wallpaper or an Apple Aerial is committed; render your own
after installing.

## Three built-in skins

| Skin | Source | Media in this repo? |
| --- | --- | --- |
| 🌊 **Open Sea** | open-sea-skin's WebGPU ocean, rendered offline | ✅ yes (ours, MIT) |
| 🌈 **Sonoma Graphic** | macOS `/System/Library/Desktop Pictures/.wallpapers/Sonoma/*.mov` | ❌ no — read from your Mac at install time |
| 🛰️ **Aerial Earth** | Apple's Aerial clips; falls back to a system dynamic HEIC | ❌ no — read from your Mac at install time |

> **About copyright**: macOS wallpapers belong to Apple.
> This repository ships **no Apple media at all** — only recipes saying where to
> read it and how to transcode it (`skins/*/skin.json`). The transcoded files live
> in your own `~/.orca-skins/` and are never committed or redistributed.
> `test/skins.test.mjs` has a test guarding exactly this.

## Install

Needs macOS, [Orca](https://orca.dev) ≥ 1.4.300, Node ≥ 20 and `ffmpeg`.

```sh
brew install ffmpeg
git clone https://github.com/d-dev0101/orca-skins.git
cd orca-skins
node bin/orca-skins.mjs status      # check this machine first
node bin/orca-skins.mjs install     # transcode + generate the plugin + install
```

The first `install` transcodes two macOS clips and takes about 3–4 minutes;
later runs hit the cache and finish in seconds.

Then, in Orca:

1. **Settings → Appearance → Theme**, pick an entry such as `开放海 · Open Sea（深色）`;
2. On the same page, **set Background Opacity below 1** (0.5–0.7 looks good).
   The wallpaper is painted **under** the UI; without this you will not see it.
   That is Orca's own behaviour and a plugin cannot change it.

## Switching skins

In **Settings → Appearance → Theme**. Every skin contributes a dark and a light
entry, so Orca's "follow the system" keeps working.

## Importing your own wallpaper

### From this Mac's system wallpapers

```sh
node bin/orca-skins.mjs system                 # list what this Mac has
node bin/orca-skins.mjs import --system 11     # by number
node bin/orca-skins.mjs import --system "Palau Jellies"   # or by name
node bin/orca-skins.mjs install                # rebuild and install
```

`system` scans three places:

- `/System/Library/Desktop Pictures/.wallpapers/<collection>/*.mov` — Sonoma-style motion wallpapers
- `/Library/Application Support/com.apple.idleassetsd/Customer/4KSDR240FPS/*.mov` — Aerial clips (names from `entries.json`)
- `/System/Library/Desktop Pictures/*.heic` — multi-frame "dynamic desktops", turned into a slow day/night loop

### From any file

```sh
node bin/orca-skins.mjs import ~/Movies/my-loop.mp4
node bin/orca-skins.mjs import ~/Pictures/wall.heic
node bin/orca-skins.mjs install
```

An image becomes a still skin; a video or a multi-frame HEIC becomes a moving one.
The file itself is never copied — only its path is recorded, and each `build`
transcodes it fresh.

### Removing one

```sh
node bin/orca-skins.mjs remove palau-jellies
node bin/orca-skins.mjs install
```

## Commands

| Command | What it does |
| --- | --- |
| `orca-skins status` | ffmpeg, orca CLI, skin count, whether it is installed |
| `orca-skins list` | every skin and whether it resolves on this machine |
| `orca-skins system [filter]` | this Mac's wallpapers |
| `orca-skins import <file>` | import a local image or video |
| `orca-skins import --system <n\|name>` | import a macOS system wallpaper |
| `orca-skins remove <id>` | drop an imported skin |
| `orca-skins build [--force] [--only a,b]` | generate the plugin folder only |
| `orca-skins install` | generate + validate + install into Orca |
| `orca-skins uninstall` | remove the plugin from Orca |
| `orca-skins sources` | online sources (reserved in this release) |

Add `--json` for machine-readable output.

## What it actually does

```
skins/<id>/skin.json          recipe: name, where to read, theme colours, background options
        │
        ├─ ffmpeg ─────────► ~/.orca-skins/cache/<id>/<hash>/
        │                      poster.webp   still shown when the video cannot play
        │                      loop.mp4      seamless loop (H.264, no audio, ≤8 MB)
        │
        └─ generate ───────► ~/.orca-skins/plugin/
                               orca-plugin.json    execution: "data"
                               themes/<id>-<base>.json
                               media/<id>/…
                                   │
                                   └─ orca plugin install ──► Orca
```

- Clips are cut into a **seamless loop**: the end cross-fades back into the start,
  so Orca's looping shows no cut.
- A multi-frame HEIC becomes a slow cross-fade through its times of day.
- Theme colours are sampled from the wallpaper and kept at ≥ 7:1 body contrast,
  or written by hand in `skin.json`.
- The generated plugin is `execution: "data"` — content only, **no approval needed**,
  nothing runs.

Orca's own details, limits and the approaches that do not work are in
[`docs/orca-notes.md`](docs/orca-notes.md).

## Downloading more skins later

This release ships no download server, but the contract is fixed — see
[`docs/registry.md`](docs/registry.md) and `src/registry.mjs`. Adding one changes
neither `skin.json` nor `build`.

## Re-rendering Open Sea

The media is committed, so you normally do not need this:

```sh
npm i -D playwright && npx playwright install chromium
node tools/ocean/render.mjs --from /path/to/open-sea-skin
```

It drives open-sea-skin's WebGPU ocean on a virtual clock, screenshots every
frame, and encodes a seamless loop with ffmpeg.

## Known limits

- **Verified on macOS only.** Transcoding and plugin generation are portable; system
  wallpaper discovery is macOS-specific.
- **The plugin cannot switch themes for you.** Orca's `appearance.apply` publishes
  colours and explicitly refuses backgrounds, so switching goes through Settings.
- **You set Background Opacity yourself**, for the same reason.
- **ffmpeg is required.** macOS's own `avconvert` cannot crop, cap the bitrate and
  drop the audio track in one pass.
- **Multi-frame HEIC resolution is capped by ffmpeg** (tile grids often decode at
  1024 px); the still falls back to `sips` for full resolution.
- **Orca may change its limits.** They are all written down in `docs/orca-notes.md`.

## Credits

- [**open-sea-skin**](https://github.com/d-dev0101/open-sea-skin) — the "Open Sea"
  realtime WebGPU ocean (MIT). Its code is not vendored here; `tools/ocean/render.mjs`
  points at a checkout and renders the media offline.
- [**deepseek-harness**](https://github.com/deepseek-ai/deepseek-harness) — DeepSeek
  Harness itself; the manifest, build and documentation conventions that open-sea-skin
  established as its plugin are the template this project follows on Orca.
- **Apple** — macOS system wallpapers, read and transcoded locally, never redistributed.
- **Orca** — `background.videoPath` was already there; this is just the first skin pack to use it.

## License

[MIT](LICENSE). The files in `skins/open-sea/assets/` are rendered by this project
and are MIT too. Anything transcoded from your Mac's system wallpapers belongs to
its original authors and is not covered by this license.
