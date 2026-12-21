# 自渲染场景 / Self-rendered scenes

每个目录是一个**可以直接打开的网页**：WebGPU + Three.js + TSL，无构建步骤，
三个文件（`index.html`、`main.js`、指向 `vendor/` 的符号链接）。
它们既是可以实时调的演示，也是壁纸素材的来源。

Each folder is **a web page you can just open**: WebGPU, Three.js and TSL, no
build step, three files (`index.html`, `main.js`, and a symlink to `vendor/`).
They are both live, adjustable demos and the source of the wallpaper media.

| 场景 | 规格书 | 皮肤 |
| --- | --- | --- |
| [`aurora/`](aurora/) | [`../prompts/aurora.md`](../prompts/aurora.md) | `aurora` |

开放海不在这里：它不是重做的，`plugin/panel/ocean/` 是
[open-sea-skin](https://github.com/d-dev0101/open-sea-skin) 原项目的原样拷贝。

Open Sea is not here: it is not a reimplementation. `plugin/panel/ocean/` is a
verbatim copy of the original [open-sea-skin](https://github.com/d-dev0101/open-sea-skin).

## 看一眼 / Look at one

```sh
node tools/scene/shot.mjs --scene scenes/aurora --at 0,10,20,30
```

## 烘焙成壁纸 / Bake it into a wallpaper

```sh
node tools/scene/render.mjs --scene scenes/aurora --name aurora --seconds 36
node bin/orca-skins.mjs install
```

虚拟时钟让渲染是确定性的：同样参数跑两遍，帧是逐字节相同的。
烘焙时覆盖层 UI 和相机自转都会关掉——前者属于实时演示，
后者在 30 秒里回不到起点，循环必然有切痕。

The virtual clock makes the render deterministic: the same parameters twice give
byte-identical frames. Baking hides the overlay UI and stops the camera drift —
the first belongs to the live demo, and the second never returns to where it
started in 30 seconds, so the loop could only ever cut.

## `vendor/` 是符号链接 / `vendor/` is a symlink

指向 `plugin/panel/ocean/vendor`，即 three.js（MIT）与 Geist（OFL）。
一份拷贝，两处使用。

It points at `plugin/panel/ocean/vendor` — three.js (MIT) and Geist (OFL).
One copy, used twice.
