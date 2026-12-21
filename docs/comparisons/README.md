# 移植忠实度 / Port fidelity

这些图回答一个问题：**把引擎的输出编码成 mp4，画面变了没有。**

这里没有「仿写」要比对。`open-sea` 皮肤不是重做的海洋——
`tools/ocean/render.mjs` 把 [open-sea-skin](https://github.com/d-dev0101/open-sea-skin)
的 `native-dist/ocean.js` 拷到临时目录，用虚拟时钟逐帧驱动它并截图，
再用 ffmpeg 编码。着色器、Gerstner 参数、解析天空、泛光、调色板，全是原项目那份文件在跑。

These answer one question: **does encoding the engine's output change the picture.**

There is no lookalike to compare against. The `open-sea` skin is not a
reimplementation: `tools/ocean/render.mjs` copies
[open-sea-skin](https://github.com/d-dev0101/open-sea-skin)'s
`native-dist/ocean.js` into a temp folder, drives it frame by frame on a
virtual clock, screenshots each frame and encodes with ffmpeg. The shaders, the
Gerstner parameters, the analytic sky, the bloom and the palettes are that
project's own file, running.

## 怎么读 / How to read them

左边是引擎画出来的那一帧（PNG，无损）。右边是最终 mp4 里**同一帧**，
标题上的 PSNR 是两者的差距。

Left is the frame the engine drew (PNG, lossless). Right is the **same frame**
out of the final mp4, with the PSNR between them in its label.

| 时间 | PSNR |
| --- | --- |
| t=0s | 26.06 dB |
| t=10s | 24.60 dB |
| t=20s | 24.59 dB |
| t=29s | 22.44 dB |

这个差距全部来自 H.264 压缩，不是内容差异：Orca 的主题背景上限是 8 MiB，
30 秒就意味着大约 1.7 Mbps，而海面的太阳闪烁正是最难压的那种高频细节。
把两张图并排看，浪形、闪烁的位置、地平线雾霭、天光都是同一帧。

All of that gap is H.264 compression, not a content difference: Orca caps a
theme background at 8 MiB, which over 30 seconds is about 1.7 Mbps, and sun
glitter on water is exactly the high-frequency detail that costs the most bits.
Side by side, the wave shapes, the position of every glint, the horizon haze
and the sky are the same frame.

## 对齐是验出来的，不是假设的 / The alignment is verified, not assumed

`render-manifest.json` 记了剪辑在引擎帧序列里的起点，但 `compare.mjs` 不信它：
它解码 mp4 的第一帧，在估计值附近逐帧搜索最匹配的引擎帧。本次搜索独立地落在
第 42 帧，正好等于 `(0.25 + 1.5) × 24`，和构造出来的起点一致。

`render-manifest.json` records where the clip starts inside the engine's frames,
but `compare.mjs` does not trust it: it decodes the clip's first frame and
searches for the reference frame it actually matches. This run landed on frame
42 independently, exactly `(0.25 + 1.5) × 24`, which is where the construction
puts it.

## 重新生成 / Regenerate

```sh
node tools/ocean/render.mjs --from /path/to/open-sea-skin \
  --seconds 36 --out /tmp/oceanA --keep-frames /tmp/oceanA/frames
node tools/compare/compare.mjs --render /tmp/oceanA --out docs/comparisons
```
