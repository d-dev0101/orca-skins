<div align="center">

# Orca Skins · Dynamic wallpapers

**Give Orca a wallpaper that moves.**
Open Sea · Apple Aerial · macOS system wallpapers · any image or video of your own

[简体中文](README.md) · English

[![license](https://img.shields.io/badge/license-MIT-138b8b)](LICENSE)

</div>

---

## What this is

[Orca](https://orca.dev) themes already support a **moving wallpaper**: a theme file
can carry a still image and a looping video, and the renderer paints the video under
the whole interface. Nobody had shipped a skin pack for it.

`orca-skins` is that skin pack: a CLI that transcodes wallpapers into what Orca
accepts, generates plain Orca plugins, and installs them. The skins then appear in
**Orca → Settings → Appearance → Theme** and switch like any theme.

The project merges two existing ones:

| Source | What it contributes |
| --- | --- |
| [open-sea-skin](https://github.com/d-dev0101/open-sea-skin) | The "Open Sea" realtime WebGPU ocean (MIT). **Its whole `native-dist/` is vendored into the panel**, not one line changed; the wallpaper media is rendered offline from it too. |
| [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | The manifest, build and documentation conventions that the Harness skin plugin established, carried over to Orca. |

See [Credits](#credits).

## What it looks like

![The Open Sea skin looping under a simulated Orca interface, dark, with a SIMULATED UI badge](docs/mockups/open-sea-dark-mockup.png)

![The liquid-glass panel, dark, over the Open Sea wallpaper](docs/mockups/panel-dark-full-mockup.png)

**Both are mockups, not screenshots of Orca.** The wallpaper and the panel are real
code really rendered — the wallpaper is the `loop.mp4` that was built, the panel is
every byte of `plugin/panel/` drawn by Chromium, and the sea inside it is the original
engine running live on WebGPU — but the window around them is drawn.
The rule is in [docs/mockups](docs/mockups/README.md): mockups are suffixed `-mockup`
and badged; only real captures go in [docs/screenshots](docs/screenshots/README.md).

## Two plugins; install what you want

| Plugin | What it does | Approval? |
| --- | --- | --- |
| **wallpaper-skins** | The wallpapers. `execution: "data"` — content only, runs nothing. | **No** |
| **skin-studio** | The panel: skin list, Apple Aerial browsing and downloads, the live Open Sea, power profiles. | Yes |

**If you just want a moving background, install the first one and grant nothing.**
The second downloads, transcodes and calls `orca`, so it runs its own code and Orca
asks you about it explicitly.

## Built-in skins

| Skin | Source | Media in this repo? |
| --- | --- | --- |
| 🌊 **Open Sea** | open-sea-skin's WebGPU ocean, rendered offline | ✅ yes (ours, MIT) |
| 🌌 **Aurora** | our own WebGPU scene ([`scenes/aurora`](scenes/aurora/)), rendered offline | ✅ yes (ours, MIT) |
| 🌈 **Sonoma Graphic** | macOS `/System/Library/Desktop Pictures/.wallpapers/Sonoma/*.mov` | ❌ no — read from your Mac |
| 🛰️ **Aerial Earth** | An Aerial macOS already downloaded, else a system dynamic HEIC | ❌ no — read from your Mac |

Plus **127 more from the Apple Aerial source**, one click each (below).

Of the four built-ins, two carry our own media (Open Sea and Aurora, about 11 MB
together) and two are recipes — transcoded from this machine's macOS wallpapers
at install time, with only a `skin.json` and a placeholder we drew in the repo.

> **About copyright**: macOS wallpapers and Apple Aerial belong to Apple.
> This repository ships **no Apple media at all**, not even a thumbnail — the list
> references Apple's own snapshot URLs rather than downloading them. Transcoded files
> live only in your own `~/.orca-skins/`. Two guards hold the line: a unit test in
> `test/skins.test.mjs` and the `guard-media` CI job.

## Install

Needs [Orca](https://orca.dev) ≥ 1.4.300, Node ≥ 20 and `ffmpeg`.

```sh
brew install ffmpeg
git clone https://github.com/d-dev0101/orca-skins.git
cd orca-skins
node bin/orca-skins.mjs status      # check this machine first
node bin/orca-skins.mjs install     # transcode + generate + install
```

The first `install` transcodes a few clips at roughly a minute each; later runs hit
the cache and finish in seconds.

Then, in Orca:

1. **Settings → Appearance → Theme.** The skins are in the Light theme and Dark theme
   pickers, grouped by Orca under **Orca Skins · 动态壁纸**. Pick one in each.
2. **Set Background Opacity below 1** (0.5–0.7 looks good).

> ⚠️ **Skip step 2 and you will see nothing at all.** This is where people get stuck.
> It defaults to **1** — a fully opaque interface — and the wallpaper is painted
> *under* it. Worse, you **cannot scroll to the setting** on the Appearance page:
> search the settings for "Background Opacity", and note it is a **stepper**, not a
> slider. Change 1 to 0.6 and press Return.
> A plugin cannot do this for you: Orca's `appearance.apply` publishes colours only.

> ℹ️ **Reinstalling the plugin resets the theme back to "built-in".** After
> `orca-skins install`, pick the theme again in Settings → Appearance. Changing the
> power profile also reinstalls, so the same applies.

For the panel:

```sh
node bin/orca-skins.mjs studio install
```

It prints exactly what Orca wants you to approve; re-run the command it shows with
`--approve`. Then open the **Skins** panel in the right sidebar.

## Apple Aerial

Apple serves the Apple TV screen-saver footage from its own public CDN
(`sylvan.apple.com` — the path [JohnCoates/Aerial](https://github.com/JohnCoates/Aerial)
has used for years). No Apple hardware is needed, so **Windows and Linux work too**.

```sh
node bin/orca-skins.mjs aerial                 # all 127, marked by what this machine has
node bin/orca-skins.mjs aerial underwater      # filter by name or category
node bin/orca-skins.mjs add "Palau Jellies"    # register one as a skin
node bin/orca-skins.mjs download <id|name>     # macOS: let the system fetch it
node bin/orca-skins.mjs install
```

**On macOS the system comes first.** macOS downloads these aerials itself when you
pick one in System Settings, so the catalogue is cross-referenced against
`com.apple.idleassetsd` and `com.apple.wallpaper`: whatever is already there is used
directly — no traffic, no wait, and Apple's media never leaves Apple's folder. For the
rest, `download` opens System Settings → Wallpaper, macOS does the downloading, and the
file is picked up here when it lands without you coming back.

**Where there is no such mechanism** (Windows, Linux, or if you simply prefer it) the
CDN is used. A 1080p original is 288 MB, so nothing is downloaded whole: ffmpeg
range-reads the https URL directly and writes a 30-second loop in about eight seconds.

The target is always **H.264 MP4**, never HEVC: Apple offers HEVC and HDR renditions,
but whether a wallpaper plays should not depend on the user's system codecs.

## Power

The wallpaper is a video that plays all day. The priority is written into the code and
into [`docs/pacing.md`](docs/pacing.md): **the wallpaper is the point, the interface
effects are the garnish, and the garnish yields first.**

```sh
node bin/orca-skins.mjs power            # current profile and why
node bin/orca-skins.mjs power eco
node bin/orca-skins.mjs install --force  # re-encode to apply
```

| Profile | What gets encoded | Interface |
| --- | --- | --- |
| `full` | 1080p / 24fps / 30s | full glass |
| `eco` | 720p / 20fps / 30s | plain translucency, no WebGL |
| `still` | **no video at all** | plain translucency |
| `auto` | from cores, memory, Apple Silicon, battery, Low Power Mode | as above |

The biggest saving is **not decoding at all**, so it is decided at encode time rather
than by dropping frames later: a 30fps ceiling (24 in practice), an encode narrowed to
the display's resolution, and a `still` profile that produces no video, so Orca never
starts a decoder.

**Pausing when the window is hidden is already Orca's own behaviour**: its renderer
pauses the background video on blur, while a modal is open, and whenever the system
asks for reduced motion. A theme cannot change that and does not need to.

The cache is capped and swept least-recently-used:

```sh
node bin/orca-skins.mjs cache
node bin/orca-skins.mjs cache --cap 1024
node bin/orca-skins.mjs cache --clear
```

## The panel

**The look** is liquid glass: a frosted surface, a Fresnel rim, one refraction sweep
across a row on hover, a long-settling press, and a very slow specular drift. It is
modelled on [liquid-glass](https://github.com/bilalgursen/liquid-glass) (MIT), but
**none of its code is used** — that project is React 19 + Tailwind v4 through a
shadcn registry and a bundler, and an Orca panel has no build step and cannot import
bare packages. The implementation here is ours (`plugin/panel/glass.css`, `glass.js`).

It is the side that yields: `backdrop-filter` covers only the panel's own small
surfaces, never a full-window layer; the sheen is **one shared WebGL canvas** that
stops redrawing when nothing moves; eco mode and `prefers-reduced-motion` drop to a
plain translucent surface and never create a WebGL context at all.

**Open Sea is live in the panel.** `plugin/panel/ocean/` is a verbatim copy of the
original `native-dist/`, and `ocean-stage.html` only supplies the element ids the
engine looks for, loading it **without `?skin=1`** so it runs in its full mode and
wires up its own controls:

- `SEA STATE` 0–100, mapped as `0.25 + v/100 × 1.5`
- `TIME OF DAY` 0–100 with the `DUSK` / `GOLDEN HOUR` / `AFTERNOON` / `MIDDAY` labels
- the `DRIFT` auto-rotate toggle and a live FPS readout
- drag to orbit, scroll to zoom, damping 0.06, polar limits

Everything the original lets you adjust, adjustable here, through the original's own
bindings.

## Importing your own wallpaper

```sh
node bin/orca-skins.mjs system                 # macOS: this Mac's system wallpapers
node bin/orca-skins.mjs import --system 11     # by number or name
node bin/orca-skins.mjs import ~/Movies/x.mp4  # any image or video
node bin/orca-skins.mjs import ~/Pictures/x.heic
node bin/orca-skins.mjs remove <id>
node bin/orca-skins.mjs install
```

An image becomes a still skin; a video or a multi-frame HEIC (a macOS "dynamic
desktop") becomes a moving one — the HEIC's frames are cross-faded into a slow loop
through its times of day. The file itself is never copied; only its path is recorded.

`system` and `--system` are macOS-only; elsewhere they explain why and point at
`aerial` instead of failing.

## Platform support

| | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Built-in Open Sea skin | ✅ | ✅ | ✅ |
| Apple Aerial online source | ✅ | ✅ | ✅ |
| Let the system download an aerial | ✅ | — | — |
| Read this machine's system wallpapers | ✅ | — | — |
| Import any image or video | ✅ | ✅ | ✅ |
| The panel and the live Open Sea | ✅ | ✅ | ✅ |

The two missing rows are macOS-only system mechanisms: other platforms have no
`idleassetsd` and no wallpaper settings pane to open.

## Pacing and verification

This sits behind code all day, so: loops of at least 30 seconds with an invisible
seam, nothing moving faster than 1–2% of screen width per second, no fast pans, no
flicker, no cuts. The test is whether it pulls your eye once in two hours of work.
The budget is in [`docs/pacing.md`](docs/pacing.md).

None of that is judged by eye:

```sh
node tools/verify/calibrate.mjs   # calibrate the metric first
node tools/verify/verify.mjs      # then measure the clips
```

`calibrate.mjs` checks the measurement itself against clips with known motion — still,
pans at 1/2/5% of width per second, a featureless gradient, a centred zoom, a rotation.
`verify.mjs` then measures format, loop seam, pace, cuts and black frames, and writes a
contact sheet. Details in [`docs/verification.md`](docs/verification.md).

## Commands

| Command | What it does |
| --- | --- |
| `status` | ffmpeg, orca, skins, profile, machine, cache |
| `list` | every skin and whether it resolves here |
| `system [filter]` | this Mac's wallpapers (macOS) |
| `aerial [filter] [--refresh]` | Apple's catalogue, marked local or remote |
| `add <id\|name>` | register an aerial as a skin |
| `download <id\|name>` | let macOS download it (macOS) |
| `import <file>` / `import --system <n>` | import |
| `remove <id>` | drop an imported skin |
| `build` / `install` / `uninstall` | the wallpaper plugin |
| `studio build` / `studio install` / `studio uninstall` | the panel plugin |
| `power <full\|eco\|still\|auto>` | power profile |
| `cache [--clear] [--cap MB]` | cache |
| `sources` | online sources |

Add `--json` for machine-readable output.

## What it actually does

```
skins/<id>/skin.json          recipe: name, where to read, colours, background, slowdown
        │
        ├─ ffmpeg ─────────► ~/.orca-skins/cache/<id>/<hash>/
        │                      poster.webp   still, for eco and for when video cannot play
        │                      loop.mp4      seamless loop (H.264, no audio, ≤8 MB, 30 s)
        │
        ├─ generate ───────► ~/.orca-skins/plugin/        execution: "data"
        │                              └─ orca plugin install ──► Orca
        │
        └─ assemble ───────► ~/.orca-skins/studio/        execution: "trusted-worker"
                               plugin/ plus src/ copied into worker/lib/
                                       └─ orca plugin install ──► Orca
```

## Downloading more skins

Apple Aerial is the first built-in source for this mechanism. The contract is in
[`docs/registry.md`](docs/registry.md) and `src/registry.mjs`; your own source is a
`~/.orca-skins/sources.json` away.

## Re-rendering Open Sea

The media is committed, so you normally do not need this:

```sh
npm i -D playwright && npx playwright install chromium
node tools/ocean/render.mjs --from /path/to/open-sea-skin --seconds 36
```

It drives the original project's WebGPU ocean on a virtual clock, screenshots every
frame, and encodes a seamless loop. Aurora uses the same pipeline over
[`scenes/aurora`](scenes/aurora/):

```sh
node tools/scene/shot.mjs   --scene scenes/aurora --at 0,10,20,30   # look at it
node tools/scene/render.mjs --scene scenes/aurora --name aurora     # bake it
```
 Baking turns the camera drift off — one line, in
the render's temp copy, never in the engine's own file — because over 30 seconds that
slow orbit never returns to where it started and the loop could only ever cut. The
panel's live preview keeps DRIFT as the original has it.

Frame-by-frame fidelity: [`docs/comparisons`](docs/comparisons/README.md).

## Known limits

- **The plugin cannot switch themes for you.** Orca's `appearance.apply` publishes
  colours and explicitly refuses backgrounds, so switching goes through Settings.
- **You set Background Opacity yourself**, for the same reason.
- **"Re-bake the wallpaper from the current sliders" is not built.** Adjusting in the
  panel is live, but turning that into a wallpaper means re-rendering locally, which
  needs Playwright's Chromium (~400 MB). The button's place is held; the decision is open.
- **ffmpeg is required.** macOS's own `avconvert` cannot crop, cap the bitrate and drop
  the audio track in one pass.
- **Multi-frame HEIC resolution is capped by ffmpeg** (tile grids often decode at
  1024 px); the still falls back to `sips` for full resolution.
- **No real screenshots yet.** Every image here is either a real render or a clearly
  labelled mockup.
- **Orca may change its limits.** They are written down in
  [`docs/orca-notes.md`](docs/orca-notes.md).
- **There is no CI coverage on macOS.** The Linux jobs (Node 20/22/24) and
  `guard-media` block the build and run every time; the **macOS job does not block**
  (`continue-on-error`), because this repository's macOS runners queue until they are
  cancelled without a single step running. So the macOS-only paths — system wallpaper
  discovery, the System Settings hand-off, `sips` frame extraction — are covered by
  hand on a real Mac and by nothing else. Verify those on a Mac when you change them.
- **Remote thumbnails do not render in the panel.** An Orca panel has no network, and
  that covers `<img src="https://…">`, so every Apple Aerial row shows a local
  placeholder rather than Apple's snapshot. The `orca-skins aerial` CLI is unaffected.

## Credits

- [**open-sea-skin**](https://github.com/d-dev0101/open-sea-skin) — the "Open Sea"
  realtime WebGPU ocean (MIT). `plugin/panel/ocean/` is a verbatim copy of its
  `native-dist/`; see the `NOTICE.md` there. Its specification is in
  [`prompts/open-sea.md`](prompts/open-sea.md).
- [**deepseek-harness**](https://github.com/deepseek-ai/deepseek-harness) — DeepSeek
  Harness itself; the conventions open-sea-skin established as its plugin are the
  template this project follows on Orca.
- [**liquid-glass**](https://github.com/bilalgursen/liquid-glass) (MIT) — the reference
  for the panel's look. None of its code is used; the reason is in "The panel" above.
- [**JohnCoates/Aerial**](https://github.com/JohnCoates/Aerial) — for documenting
  Apple's aerial CDN over the years.
- [**three.js**](https://threejs.org) (MIT) and the **Geist** fonts (OFL), which ship
  with the ocean engine.
- **Apple** — macOS system wallpapers and Aerial footage, read and transcoded locally,
  never redistributed.
- **Orca** — `background.videoPath` was already there; this is just the first skin pack
  to use it.

## License

[MIT](LICENSE). `skins/open-sea/assets/*` is rendered by this project and is MIT too.
`plugin/panel/ocean/` comes from open-sea-skin (MIT) and its dependencies (three.js
MIT, Geist OFL). Anything transcoded from your machine's wallpapers or from Apple's
servers belongs to its original authors and is not covered by this license.
