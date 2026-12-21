# 验证 / Verification

不靠眼睛判断，也不靠形容词。

## 先标定指标，再量内容 / Calibrate the metric before measuring content

```sh
node tools/verify/calibrate.mjs
```

造 8 个**已知答案**的片段再去量它们：静止、1%/2%/5% 的匀速平移、
纯渐变的静止与平移、居中的缓慢缩放、缓慢旋转。

最近一次结果：

| 用例 | 期望 | 实测 |
| --- | --- | --- |
| 静止 | 0%/s | 0%/s |
| 平移 1% | 1%/s | 1.06%/s |
| 平移 2% | 2%/s | 1.99%/s |
| 平移 5% | 5%/s | 5.04%/s |
| 纯渐变静止 | 0%/s | 0%/s |
| 纯渐变平移 1% | 1%/s 或「测不出」 | 测不出（局部 2.28%/s） |
| 居中缩放 | 无净平移 | 全局 0.02%/s，局部 0.87%/s |
| 缓慢旋转 | 无净平移 | 全局 0.02%/s，局部 0.87%/s |

**为什么要这么做**：最早的实现用的是朴素块匹配，结果 `macos-aerial`
明明在变却报 0%，`macos-sonoma-graphic` 帧间变化最小却报了全场最快。
平滑渐变上的块匹配代价曲面是平的，极小值是噪声；而只看平移的搜索对缩放和旋转一律报 0，
读起来像「很慢」，其实是「没测出来」。

现在的做法：FFT 相位相关求全局平移（子像素精度），用相关峰相对曲面均值的高度作为**置信度**，
再用「是否存在另一个足够远的相当高的峰」作为**歧义度**排除周期性内容。
两道门槛任一不过就报 `not measurable`，绝不给一个自信的错数。
缩放和旋转由网格块匹配兜底——那里每一块都在动，只是没有净平移。

## 再量每一段片子 / Then measure the clips

```sh
node tools/verify/verify.mjs
```

| 检查 | 判据 |
| --- | --- |
| 格式 | H.264、无音轨、≤8 MiB、≤2,304,000 像素、≤60 秒 |
| 时长 | ≥ 30 秒 |
| 帧率 | ≤ 30fps |
| 接缝 | 见下 |
| 节奏 | ≤ 2% 屏幕宽度每秒 |
| 剪辑点 | 相邻帧亮度平均绝对差 < 12/255 |
| 黑帧 | 0 |

### 接缝为什么是相对的 / Why the seam check is relative

绝对 PSNR 在这里是错的指标：开放海**相邻两帧**之间本来就只有约 32 dB（海面闪烁），
30 dB 的门槛在那里既达不到也没意义；而静止渐变相邻帧有 46 dB，40 dB 在那里反而是跳变。

所以比的是「接缝处的变化相对这条片子自己普通帧间变化的倍数」：

| 皮肤 | 接缝变化 | 普通帧间变化 | 倍数 |
| --- | --- | --- | --- |
| open-sea | 5.11 | 4.95 | 1.03× |
| macos-aerial | 1.69 | 2.21 | 0.76× |
| aerial-barracuda | 3.68 | 4.25 | 0.87× |
| aerial-palau-jellies | 1.10 | 0.69 | 1.61× |
| macos-sonoma-graphic | 0.92 | 0.19 | 4.92×（绝对值 0.36%，远低于可察觉） |

判据是 ≤3 倍，或绝对变化 ≤1.5/255。第二条给极静的素材用：
那种片子普通帧间变化只有五分之一个色阶，再完美的交叉淡入也是它的大倍数，
但绝对变化远在能察觉之下。

### 编码时怎么做出无缝的 / How the loop is made seamless

1. 在候选区间里扫一圈，挑**首尾最接近**的切点（本地素材；远端素材每取一帧
   都是一次 range 请求，所以跳过这步靠淡入淡出）；
2. 片尾交叉淡入回片头；
3. **最后零点几秒是纯粹的首段内容**——`xfade` 的最后一帧还残留几个百分点的旧片，
   在闪烁的水面上那点残留正好就是能看出循环的东西。

## 移植忠实度 / Port fidelity

见 [`comparisons/`](comparisons/README.md)：引擎画的那一帧与最终 mp4 里同一帧并排，
附 PSNR。对齐关系不是假设的——`compare.mjs` 解码 mp4 第一帧后在引擎帧序列里搜索匹配，
独立地落在构造算出来的那一帧上。

### 可复现 / Reproducible

同样参数跑两遍，前 160 帧里 **159 帧逐字节相同**，唯一不同的一帧 PSNR 59.1 dB
（远超视觉无损）。虚拟时钟让渲染是确定性的。

Two independent renders with identical parameters: **159 of the first 160 frames
are byte-identical**, and the one exception differs at 59.1 dB. The virtual clock
makes the render deterministic.

## 解码开销 / Decode cost

```sh
node tools/perf/decode.mjs
```

`ffmpeg -benchmark` 的软解开销，每秒视频消耗的 CPU 秒数：

| 皮肤 | 软解开销 |
| --- | --- |
| aerial-barracuda | 9.7% 单核 |
| aerial-palau-jellies | 9.0% |
| open-sea | 8.8% |
| macos-aerial | 8.6% |
| macos-sonoma-graphic（12fps） | 4.3% |

这是**软解上限**；真机上 H.264 走硬件解码，实际远低于此。
慢放到 12fps 的那条正好是一半，说明帧率就是解码开销。

浏览器内的播放开销在无头环境**测不出来**：无头 Chromium 没有合成器，
`<video>` 根本不呈现帧，主线程是空的。这个数字要在 Orca 里量，
目前还没有（见 README 的已知限制）。
