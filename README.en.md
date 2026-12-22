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
| 🌊 **Open Sea** | open-sea-skin's WebGPU ocean, rendered offline: SEA STATE 85 swells at dusk | ✅ yes (ours, MIT) |
| 🌊 **Open Sea · Afternoon** | The same engine at SEA STATE 45, a calm afternoon (**off by default**, below) | ✅ yes (ours, MIT) |
| 🌌 **Aurora** | our own WebGPU scene ([`scenes/aurora`](scenes/aurora/)), rendered offline | ✅ yes (ours, MIT) |
| 🌈 **Sonoma Graphic** | macOS `/System/Library/Desktop Pictures/.wallpapers/Sonoma/*.mov` | ❌ no — read from your Mac |
| 🛰️ **Aerial Earth** | An Aerial macOS already downloaded, else a system dynamic HEIC | ❌ no — read from your Mac |

Plus **127 more from the Apple Aerial source**, one click each (below).

Of the five built-ins, three carry our own media (Open Sea, Open Sea · Afternoon and
Aurora, about 18 MB together) and two are recipes — transcoded from this machine's macOS
wallpapers at install time, with only a `skin.json` and a placeholder we drew in the repo.

**Open Sea · Afternoon ships disabled.** It is the previous default clip, kept for anyone
who prefers a quiet backdrop. Each skin costs about 6 MB of Orca's 50 MB plugin budget, so
it is not installed unless you set `enabled` to `true` in its `skin.json`.

> **About copyright**: macOS wallpapers and Apple Aerial belong to Apple.
> This repository ships **no Apple media at all**, not even a thumbnail — the list
> on the command line references Apple's own snapshot URLs rather than downloading them,
> and in the panel, which has no network, the worker fetches a snapshot, scales it to
> 248 px and hands it over as a data URI that never leaves your machine. Transcoded files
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
2. **Set Background Opacity below 1** (**0.5** recommended; anything at or below 0.75 measures the same).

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

### Wallpaper strength (adjustable in the panel)

The "Orca Skins" card has a **Wallpaper strength** slider.

Orca paints a veil of the theme's background colour over the wallpaper at `1 − this
value`, so higher shows more of the picture and 1 paints no veil at all. **0.85–0.95
works well**; the built-in skins now default to 0.9, up from 0.6.

The measured gain is **modest**, in both themes:

| Theme | Strength | Mean | Contrast (sd) | As % of mean |
| --- | --- | --- | --- | --- |
| Light | 0.60 | 230.5 | 6.00 | 2.6% |
| Light | 0.95 | 225.8 | 7.66 | 3.4% |
| Dark | 0.60 | 49.0 | 5.25 | 10.7% |
| Dark | 0.95 | 58.6 | 6.95 | **11.9%** |

The absolute gain is similar either way (+28% and +32%), but the last column is what the
eye actually judges: in the dark theme the wallpaper's variation is 11.9% of the
background level against 3.4% in the light one, 3.5x more.

Which gives better advice than any slider: **use a dark theme if you want the wallpaper
to be obvious.** A light interface is white and so is its veil, so the whole picture sits
in the highlights and the waves get flattened against it. That is inherent to the light
theme, not a value someone set wrong.

**"I cannot see the wallpaper at all" is almost always Background Opacity still at 1.**

Press Apply afterwards to rebuild. Rebuilding reinstalls the themes, which resets Orca's
theme choice, so pick the skin again in Settings → Appearance.

This is **not** the same value as Background Opacity above. That one is an Orca app
setting controlling the interface surface, it removes the wallpaper entirely when it
equals 1, and no plugin can reach it. This one belongs to the theme, and the plugin can.

### Apply as wallpaper

Set the sea to what you want in the panel, press "Apply as wallpaper", and it renders
that exact set of values into a looping clip on this machine, registers it as a skin
called "Open Sea (yours)" and installs it. Then pick it in Settings → Appearance.

- **It does not block the panel.** A bake takes minutes, so the worker returns a job id
  immediately and reports progress through events. The panel stays usable throughout and
  the button itself becomes "Cancel".
- **It can be cancelled.** Cancelling takes effect at once, the rendered frames are
  thrown away, and your current theme is left alone.
- **Failures say what happened.** No bakeable engine, an engine that will not start,
  a missing ffmpeg — each one is written into the panel rather than leaving a button
  that does nothing when pressed.
- **The settings come from the live preview.** SEA STATE, TIME OF DAY and DRIFT as they
  stand in the "Open Sea" tab are what gets baked: what you see is what you get.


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

## Measured cost

These are **measured on a real machine**, not estimated.

18-core · 64 GB · Apple Silicon (on battery while sampling) · Orca 1.4.317 · 2026-12-22

| Condition | Median CPU (total) | of which gpu-process | Median memory | |
| --- | --- | --- | --- | --- |
| No wallpaper (built-in theme) | 40.6% | 31.0% | 2401 MB | baseline |
| Full profile, wallpaper playing | 46.2% | 35.9% | 2369 MB | **+5.6 points** over baseline |
| Eco profile, wallpaper playing | 46.3% | 36.0% | 2462 MB | level with full — see below |
| Still profile (emits no video) | 41.1% | 31.0% | 2538 MB | **identical** to baseline; no decoder ever started |
| Full profile, window unfocused | 2.7% | 0% | 2647 MB | Orca pauses the video |

**How to read this.** The absolute numbers are high and should not be quoted on their
own: an agent session was running inside Orca throughout, and its own UI rendering and
compositing account for most of the baseline. What means something is the **difference
between rows** — all five were sampled back to back with window state and session
activity held as steady as possible.

Three conclusions:

- **The wallpaper itself is worth about 5 points of one core** (46.2 − 40.6). That is
  what a 1080p/24fps loop costs with hardware decoding.
- **The still profile really is free**: 41.1% against a 40.6% baseline, with gpu-process
  at 31.0% on both sides. `still` emits no videoPath, so Orca never creates a decoder.
  That validates the design.
- **Unfocusing the window drops it to 2.7% with the GPU at zero** — the largest single
  saving here. That is Orca's own behaviour, not this project's, but it means a
  wallpaper in a background window is genuinely free.

**Why doesn't eco save anything?** 720p/20fps measured the same as 1080p/24fps (36.0%
against 35.9%). With hardware decoding on Apple Silicon the decode is not the
bottleneck — **full-screen compositing** is, and that costs the same regardless of
source resolution. So on this class of machine `eco` saves encoding time and disk, not
runtime CPU. On a weaker machine falling back to software decoding the gap should be
real, but I have no such machine to check on, so that is not written as a conclusion.

**Method.** `tools/perf/orca-cost.mjs` splits Orca's whole process tree by Chromium's
`--type=` into main / gpu-process / renderer / utility, takes a 10-second window, and
divides the **difference in cumulative CPU time** by wall clock to get percent-of-one-core.
It drops the first third of the samples and takes medians, 180 seconds per condition.
**Do not use `ps -o %cpu`**: on macOS that is an average over the process's whole
lifetime. The first version of this tool did, and produced self-contradictory results —
wallpaper playing measured *lower* than not playing, and two profiles came out at 0%.

**Controlled variables.** The `skin-studio` panel was unloaded during all five runs (its
live WebGPU ocean is itself a GPU load), and all three profiles were pre-encoded into
the cache, so no ffmpeg ran while sampling — switching profiles was just a file copy.
Background Opacity was fixed at 0.6.

## Render engine: no 400 MB download

Baking the panel's current settings into a wallpaper needs a browser with WebGPU.
Playwright's Chromium is the ready-made answer, and the worst one — a ~400 MB download
for a button most people press once.

So the engines are probed in the order below, and each one is **actually asked for a
WebGPU adapter** rather than having its version number read:

```sh
node tools/engine/detect.mjs
```

### Priority

| # | Engine | Download | One re-bake (864 frames / 1080p / 24fps) |
| --- | --- | --- | --- |
| 1 | An already-installed **Chrome / Edge / Brave / Chromium** | 0 | measured **4.0 minutes** |
| 2 | **Orca's own browser** | 0 | measured 12.2 minutes, and cannot bake at all (below) |
| 3 | Playwright's Chromium | 0 if already cached, else ~400 MB | measured about 4 minutes |

Where Chrome's figure comes from (2026-12-22, the same 18-core Apple Silicon machine):
of 297.6 seconds end to end, capture took 203 (864 frames, **0.235 s/frame**), encoding
34, and warmup 1. A further 60 went on detecting engines for the first time, which the
panel's path does not pay — the worker caches detection — so pressing the button costs
about **4.0 minutes**, and a first run from the command line 5.0.

Against 0.85 s/frame for Orca's own browser that is 3.6× faster, which matches the
"about three times" claim above.

**No position in this list ever makes you download 400 MB.** The third only counts when
that Chromium is already sitting in `~/.cache/ms-playwright`; otherwise it is listed
purely to tell you the option exists and what it would cost, and is never auto-selected.

Why a local browser outranks Orca: both are zero-download, but the local browser is
about three times faster. The slowness is not rendering — it is **one Orca CLI round
trip per frame**, measured at 0.85 s/frame, which is 12.2 minutes for 864 frames. Orca's
own browser stays as the floor: if you have Orca you have it, so **there is always a
usable engine**.

All three figures in that column were really run on this machine; none is an estimate.

### Falling back is silent

Not finding Chrome is not an error, it just moves to the next one. The button is only
greyed out, with a reason, when **every** position fails to answer. Note also that
answering "no" and *not answering* are different: a probe that times out or fails to
start is **retried once**, because the fallback is silent and one unlucky timeout would
quietly drop the machine from Chrome to the three-times-slower Orca browser with nothing
said. A probe that genuinely answered "no WebGPU" is not retried — that is a real answer.

### Measured here (2026-12-22)

| Engine | WebGPU | Download |
| --- | --- | --- |
| **Google Chrome 159.0.8154.113** ← chosen | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Microsoft Edge 152.0.4191.53 | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Orca's own browser | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Playwright Chromium (chromium-1248) | ✓ `adapter=apple/metal-3 device=ok` | 0 (already cached) |

### The driver: playwright-core, not playwright

The project depends on `playwright-core` (~14 MB to download, 16 MB unpacked, 125 files).
It is the driver only: it **carries no browser and downloads none**, and drives whichever
Chromium detection found already on the machine.

It is not the same package as `playwright`, whose install *does* fetch browsers — the
very 400 MB this avoids. If you see "playwright" in the dependencies, check which one.

An Orca plugin may only load files inside itself, so `orca-skins studio build` copies the
library into the panel plugin, which brings it to about 32 MB against Orca's 50 MB and
2000-file limits.

### Pinning one

Set an environment variable to an id from the table above, or to a kind
(`browser` / `orca` / `playwright`):

```sh
ORCA_SKINS_ENGINE=orca   node tools/engine/detect.mjs   # always Orca's own
ORCA_SKINS_ENGINE=chrome node tools/engine/detect.mjs   # always Chrome
```

If the one you pinned is not usable this **does not fail** — it still falls back in the
order above, and the panel says "X is not usable here, fell back to Y".

The panel names which engine it will use, and the expected time, above the button — the
one detection actually chose, never a hard-coded name. When nothing is detected the
button is greyed out with the reason, rather than doing nothing when clicked.

## Known limits

- **The plugin cannot switch themes for you.** Orca's `appearance.apply` publishes
  colours and explicitly refuses backgrounds, so switching goes through Settings.
- **You set Background Opacity yourself**, for the same reason.
- **Baking needs a local Chrome, Edge or Chromium.** Orca's own browser answers the
  WebGPU probe, but it is an Electron app already running rather than a Chromium binary
  that can be launched, so it cannot drive a bake. With no bakeable engine the button is
  greyed out and says so. Still no 400 MB download.
- **ffmpeg is required.** macOS's own `avconvert` cannot crop, cap the bitrate and drop
  the audio track in one pass.
- **Multi-frame HEIC resolution is capped by ffmpeg** (tile grids often decode at
  1024 px); the still falls back to `sips` for full resolution.
- **Simulated UI is always labelled.** Real captures live in
  [`docs/screenshots`](docs/screenshots/); anything with drawn Orca chrome around it is
  in `docs/mockups/`, suffixed `-mockup`, with a badge rendered into the image.
- **An Orca plugin is capped at 50 MB and 2000 files, and each skin is roughly one 6 MB
  video.** Four built-ins plus a few added aerials plus one baked variant reaches the cap.
  `orca-skins build` measures what it produced and fails with the per-skin sizes, naming
  which to disable, rather than letting `install` refuse it with only a byte count.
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
