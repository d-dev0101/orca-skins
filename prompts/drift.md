# Drift

> **状态：规格已写，未实现。** 这一版只发了 `open-sea` 和 `aurora` 两套自渲染皮肤。
> 按「宁缺毋滥」的要求，达不到 open-sea 水准的场景不凑数。这份文件是下一轮的入口。
>
> **Status: specified, not built.** This release ships two self-rendered skins,
> `open-sea` and `aurora`. Under "fewer and better", a scene that does not reach
> Open Sea's standard does not get shipped to make up a number. This is the
> entry point for the next pass.

你是一名世界级的 3D 图形工程师，精通 WebGPU、受物理启发的程序化动画、实时着色器、Three.js 以及 Three.js Shading Language（TSL）。请使用 WebGPU、Three.js 和 TSL 节点着色器，构建一个完整的、具备生产质量的全屏网站，渲染一个缓慢演化的二维涡量场：一层被自身速度场反复扭曲的染料，像墨滴在糖浆里化开，但永远不会化尽。

最终结果必须是下述规格的忠实实现。不要使用占位代码、静态截图、预渲染视频、纯 CSS 的仿制品，或任何现成的流体库。

**这是 IDE 的背景，不是屏保。** 节奏约束见第 13 节，违反任何一条都算不合格。

## 1. 交付物与项目结构

与 [`open-sea.md`](open-sea.md) 第 1 节完全相同：`index.html` + `main.js`，
浏览器原生 ES 模块与 import map，无构建步骤。模块目标：

- `three` / `three/webgpu` -> `three@0.178.0/build/three.webgpu.js`
- `three/tsl` -> `three@0.178.0/build/three.tsl.js`
- `three/addons/` -> `three@0.178.0/examples/jsm/`
- `OrbitControls`、`bloom` 同上。

字体 Geist Sans 400/500 与 Geist Mono 400。**不使用任何图像纹理、HDRI、模型或视频。**

## 2. 技术架构

这个场景没有几何体可言：它是一个全屏四边形 + 一个片段节点。

1. `THREE.WebGPURenderer`，抗锯齿，`powerPreference: 'high-performance'`。
2. 一个 `PlaneGeometry(2, 2)` 配 `MeshBasicNodeMaterial`，顶点节点直接输出 `vec4(positionLocal.xy, 0, 1)`，即不经过任何矩阵的全屏三角形/四边形。
3. 正交相机 `OrthographicCamera(-1, 1, 1, -1, 0, 1)`。
4. `THREE.PostProcessing` + TSL `bloom(sceneColor, 0.34, 0.5, 0.85)`。泛光要**比海洋和极光都弱**，这个场景靠色彩不靠辉光。
5. **不使用 OrbitControls**：没有可绕行的三维物体。取而代之的是一个二维的"取景"交互——拖拽平移 `uCenter`，滚轮缩放 `uScale`，两者都有阻尼。
6. 普通 DOM 控件直接更新 uniform。

## 3. Uniform

- `uTime`：动画时间，初始 `0`；
- `uCenter`：`vec2`，取景中心，初始 `(0, 0)`；
- `uScale`：取景缩放，初始 `1.0`，范围 `0.45 .. 2.4`；
- `uViscosity`：域扭曲强度，`0.25 .. 1.35`；
- `uVorticity`：涡旋强度，`0.2 .. 1.6`；
- `uPalette`：调色板插值位置，`0 .. 1`；
- `uDeep` / `uMid` / `uBright`：三个调色板颜色；
- `uAspect`：视口宽高比。

## 4. 噪声栈

与 `open-sea.md` 第 5 节**逐字相同**的 `hash2` / `gradNoise` / `fbm`：
常量 `(127.1, 311.7)`、`(269.5, 183.3)`、`fract(sin(v) * 43758.5453)`、
五次曲线 `f^3 * (f * (f * 6 - 15) + 10)`、三个八度 `1 / 0.5 / 0.25`，
偏移 `(17.3, 9.1)` 与 `(42.7, 28.6)`。三套皮肤共用同一套噪声，颗粒同源。

额外需要一个**双通道**版本：

```
fbm2(p) = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)))
```

## 5. 域扭曲（核心）

这是整个场景的全部内容，必须严格按下式实现（Iñigo Quílez 的经典域扭曲，
但每一个常量都在这里钉死）：

```
q = fbm2(p + vec2(0.0, 0.0))
r = fbm2(p + q * 4.0 * uViscosity + vec2(1.7, 9.2) + uTime * 0.0045)
f = fbm(p + r * 4.0 * uViscosity)
```

注意 `uTime * 0.0045`：**这是整个场景唯一的时间项**，一个完整的域穿越周期
超过 200 秒。不要在 `q` 或 `f` 上再加时间项，那会让画面"沸腾"。

涡量：在 `r` 上做一次有限差分旋度，

```
eps = 0.0035
curl = (fbm(p + r * 4.0 + vec2(0, eps)) - fbm(p + r * 4.0 - vec2(0, eps))
      - fbm(p + r * 4.0 + vec2(eps, 0)) + fbm(p + r * 4.0 - vec2(eps, 0))) / (2.0 * eps)
```

把 `curl * 0.012 * uVorticity` 加回 `f`，得到最终标量场。

## 6. 着色

1. 把 `f` 从大致 `[-1.2, 1.2]` 重映射到 `[0, 1]`：`v = clamp(f * 0.42 + 0.5, 0, 1)`。
2. 三段混合：`v < 0.45` 在 `uDeep` 与 `uMid` 之间，`v >= 0.45` 在 `uMid` 与 `uBright` 之间，
   混合权重各自用 `smoothstep` 而不是线性。
3. 等值线：`bands = abs(fract(f * 3.0) - 0.5)`，`smoothstep(0.46, 0.5, bands)` 的结果
   以 `0.06` 的强度**减去**亮度。这给出染料边界的细纹，不要超过 `0.08`，否则像等高线图。
4. `length(q)` 作为"湍流强度"，以 `0.14` 的强度向 `uBright` 混合，让涡心更亮。
5. 暗角：`1.0 - 0.28 * pow(length(uv), 2.2)`。

## 7. 调色板

三个 CPU 端预设，按 `uPalette` 插值（滑块 `0..100`）：

`INK`（墨）：deep `(0.016, 0.027, 0.055)`，mid `(0.09, 0.22, 0.34)`，bright `(0.55, 0.78, 0.82)`；
`EMBER`（炭）：deep `(0.035, 0.017, 0.028)`，mid `(0.28, 0.11, 0.10)`，bright `(0.92, 0.62, 0.36)`；
`MOSS`（苔）：deep `(0.015, 0.035, 0.028)`，mid `(0.10, 0.24, 0.17)`，bright `(0.72, 0.84, 0.52)`。

`0 .. 0.5` 在 INK 与 EMBER 之间，`0.5 .. 1` 在 EMBER 与 MOSS 之间。
标签：`< 0.25` -> `INK`；`< 0.58` -> `EMBER`；否则 `MOSS`。滑块初始 `18`，显示 `INK`。

## 8. 取景交互

- 指针按下并拖动：`uCenter -= delta / (viewportHeight * uScale) * 2.0`，带 `0.08` 的阻尼；
- 滚轮：`uScale *= exp(-deltaY * 0.0012)`，钳制到 `0.45 .. 2.4`，同样阻尼；
- 触摸：单指平移，双指捏合缩放；
- `touch-action: none`。

**没有自动平移。** 这个场景静置时取景完全不动，只有场本身在演化。
这是它与前两个场景最大的不同，也是它作为背景最安静的理由。

## 9. 覆盖层界面

与 `open-sea.md` 第 10 节同构。强调色 `#8fe9e4` 改为 `#c9a6ff`。

- 眉题 `REALTIME FLOW`；标题 `DRIFT`；
- 副标题 `Domain warping · curl noise · three-stop palette`；
- `VISCOSITY` 滑块，初始 `55`，映射 `uViscosity = 0.25 + v/100 * 1.1`；
- `VORTICITY` 滑块，初始 `40`，映射 `uVorticity = 0.2 + v/100 * 1.4`；
- `PALETTE` 滑块，初始 `18`，带 INK / EMBER / MOSS 标签；
- 底部一行：`RESET` 药丸按钮（把 `uCenter` 和 `uScale` 以 `1.2s` 缓动回初值）+ 实时 FPS。

底部提示改为 `DRAG TO PAN — SCROLL TO ZOOM`。

## 10. 渲染器与色调映射

- 背景 `#05070a`；像素比 `min(devicePixelRatio, 2)`；
- `ACESFilmicToneMapping`，曝光 `1.0`；
- 尺寸变化时更新 `uAspect` 与渲染器尺寸。

## 11. 加载与失败状态

与 `open-sea.md` 第 11 节同构，标题 `DRIFT`，光条用 `#c9a6ff`。

## 12. 动画循环与生命周期

与 `open-sea.md` 第 12 节同构：增量钳制 `0.1`、阻尼更新、后期处理渲染、
每 `0.5s` 更新 FPS、首帧后展示 UI、`document.hidden` 时暂停并在恢复时重置时间戳。

## 13. 节奏约束（硬性）

- **循环不少于 30 秒且首尾无缝。** 唯一的时间项 `uTime * 0.0045` 周期 > 200 秒，
  所以 30 秒的截段必须靠交叉淡入淡出闭合，烘焙时由 `tools/scene/render.mjs` 处理。
- **移动速度 ≤ 每秒屏幕宽度的 1%。** 这个场景没有平移，约束落在场的演化速率上：
  相邻两秒的画面差异（平均绝对亮度差）不得超过 `1.5 / 255`。
- **禁止沸腾。** 不要在多个噪声层上独立加时间项。
- **判据**：盯着屏幕写两小时代码，不应该被它吸引注意力一次。

## 14. 质量与实现约束

与 `open-sea.md` 第 14 节相同，另加：

- 不要使用任何流体求解器、不要用 `WebGLRenderTarget` 做反馈循环、不要存帧。
  这个场景必须是**无状态的纯函数**：给定 `uTime` 与 uniform，画面唯一确定。
  这是它能被确定性烘焙的前提。
- 不要用 `dFdx`/`dFdy` 估算旋度；用第 5 节给定的有限差分。

## 15. 验收清单

- 受支持的浏览器初始化 `WebGPURenderer` 时没有控制台错误。
- 画面是域扭曲的结果，能看到染料被自身速度场拉伸、折叠、卷入涡心。
- `VISCOSITY` 实时改变扭曲强度，低值接近平滑噪声，高值出现明显折叠。
- `VORTICITY` 实时改变涡心的锐利程度。
- `PALETTE` 在三个预设之间连续过渡，标签正确。
- 等值线细纹存在但不喧宾夺主（强度 ≤ 0.08）。
- 拖拽平移和滚轮缩放都有阻尼，`RESET` 以 `1.2s` 缓动回初值。
- 静置时取景完全不动。
- 泛光、ACES、FPS、加载界面、错误界面、可见性暂停、高 DPI 上限都正常。
- **无状态**：把 `uTime` 设回某个旧值，画面逐像素回到那一刻。
- **节奏**：`tools/verify/verify.mjs` 量 30 秒录制，相邻秒的平均绝对亮度差 ≤ 1.5/255，
  接缝 ≤ 3 倍普通帧间变化，无剪辑点，无黑帧。
- 没有使用任何图像、纹理、视频、模型或隐藏的降级渲染。

现在实现整个网站。返回 `index.html` 和 `main.js` 的完整内容，并附上运行说明。
