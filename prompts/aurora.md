# Aurora

你是一名世界级的 3D 图形工程师，精通 WebGPU、受物理启发的程序化动画、实时着色器、Three.js 以及 Three.js Shading Language（TSL）。请使用 WebGPU、Three.js 和 TSL 节点着色器，构建一个完整的、具备生产质量的全屏网站，渲染一片持续演化的高纬度夜空：星场、银河带，以及一道缓慢飘动的极光帷幕。

最终结果必须是下述规格的忠实实现，而不是一个泛泛的"极光演示"。要实现列出的每一个视觉系统、控件、动画、响应式行为、加载状态、错误状态和性能保障措施。不要使用占位代码、静态截图、预渲染视频、纯 CSS 的仿制品，或贴图式的光带。

**这是 IDE 的背景，不是屏保。** 节奏约束是硬性的，写在第 13 节，违反任何一条都算不合格。

## 1. 交付物与项目结构

创建一个自包含的静态网站，且仅包含以下两个主要文件：

- `index.html`：语义化标记、所有覆盖层 UI、加载/错误界面、响应式 CSS、字体声明以及 import map。
- `main.js`：WebGPU 能力检测、Three.js/TSL 场景搭建、程序化星场与极光着色器、后期处理、控件、UI 绑定、尺寸调整逻辑、动画循环、FPS 显示以及错误处理。

使用浏览器原生 ES 模块和 import map。不要依赖 React、Vue、打包器、服务器框架或构建步骤。

为保证确定性的兼容性，使用以下精确的模块目标：

- `three` 和 `three/webgpu` -> `https://cdn.jsdelivr.net/npm/three@0.178.0/build/three.webgpu.js`
- `three/tsl` -> `https://cdn.jsdelivr.net/npm/three@0.178.0/build/three.tsl.js`
- `three/addons/` -> `https://cdn.jsdelivr.net/npm/three@0.178.0/examples/jsm/`
- `OrbitControls` 来自 `three/addons/controls/OrbitControls.js`
- `bloom` 来自 `three/addons/tsl/display/BloomNode.js`

从 jsDelivr 上的 Fontsource 以 WOFF2 格式加载 Geist Sans 400/500 和 Geist Mono 400。不要使用图像纹理、HDRI、模型、视频或任何外部视觉资源。整个场景必须通过数学方式生成。

## 2. 所需的技术架构

1. 一个 `THREE.WebGPURenderer`，配置抗锯齿和 `powerPreference: 'high-performance'`。
2. 一个巨大的背向球体（星穹），`SphereGeometry(4000, 64, 32)`，用 TSL 片段节点同时绘制夜空渐变、星场和银河带。
3. **四层**独立的极光帷幕，每层是一个高而薄的圆柱面片，由 TSL 顶点节点做水平褶皱位移，由 TSL 颜色节点做高度相关的发光。
4. 一个 `THREE.PostProcessing` 节点图：场景通道 + TSL 泛光。
5. `OrbitControls`，阻尼 0.06，极慢自动旋转。
6. 普通 DOM 控件，取值直接更新 TSL uniform，不重建材质或几何体。

导入并使用的 TSL 原语：`Fn`、`pass`、`uniform`、`float`、`vec2`、`vec3`、`vec4`、`sin`、`cos`、`dot`、`normalize`、`mix`、`pow`、`max`、`min`、`abs`、`clamp`、`fract`、`floor`、`smoothstep`、`step`、`exp`、`length`、`positionLocal`、`positionWorld`、`cameraPosition`、`uv`。

## 3. Uniform 与共享场景状态

创建以下 TSL uniform：

- `uTime`：经过的动画时间，初始化为 `0`；
- `uActivity`：极光活动度，初始由 UI 推导，范围 `0.2 .. 1.8`；
- `uAltitude`：帷幕高度比例，`0.6 .. 1.6`；
- `uGreen`：低空发射颜色，默认 `(0.18, 1.00, 0.52)`（对应 557.7 nm 氧原子绿线）；
- `uCrimson`：高空发射颜色，默认 `(0.86, 0.16, 0.42)`（对应 630.0 nm 氧原子红线）；
- `uViolet`：底缘发射颜色，默认 `(0.42, 0.26, 0.90)`（对应 427.8 nm 氮分子离子带）；
- `uZenith`：天顶色，默认 `(0.016, 0.024, 0.055)`；
- `uHorizon`：地平色，默认 `(0.045, 0.058, 0.102)`；
- `uStarGain`：星等增益，`0.4 .. 1.6`；
- `uMilkyWay`：银河带强度，`0 .. 1`。

星空、银河与极光必须共享 `uZenith` / `uHorizon`，使夜空底色与极光的大气散射保持一致。

## 4. 程序化噪声栈

与 `open-sea.md` 使用**同一套**噪声实现，保证两套皮肤的颗粒感同源：

1. `hash2(p)`：两次点积，常量 `(127.1, 311.7)` 和 `(269.5, 183.3)`，然后 `fract(sin(value) * 43758.5453) * 2 - 1`。
2. `hash3(p)`：三维版本，常量 `(127.1, 311.7, 74.7)`、`(269.5, 183.3, 246.1)`、`(113.5, 271.9, 124.6)`。
3. `gradNoise(p)`：晶格角点、梯度点积、双线性插值、五次曲线 `f^3 * (f * (f * 6 - 15) + 10)`。
4. `fbm(p)`：三个八度——`gradNoise(p)` + `0.5 * gradNoise(p * 2.04 + (17.3, 9.1))` + `0.25 * gradNoise(p * 4.11 + (42.7, 28.6))`。
5. `fbm5(p)`：五个八度，倍率 `2.03`，增益 `0.5`，每层偏移 `(19.7, 7.3)`，供银河带使用。

## 5. 星场

在星穹的片段节点中实现，**不使用点精灵、不使用纹理**：

1. 把方向向量投影到三组正交的平面坐标上（`dir.xy`、`dir.yz`、`dir.zx`），避免极点处的密度堆积。
2. 对每组坐标乘以 `220.0` 后取晶格：`cell = floor(p)`，`local = fract(p)`。
3. 用 `hash3(cell)` 取出该格的星：
   - 星心偏移 `(hash.x, hash.y) * 0.8 + 0.1`；
   - 星等 `m = hash.z * 0.5 + 0.5`；
   - 只有 `m > 0.86` 的格子有星（约 14% 的格子，视觉上约 1800 颗可见星）。
4. 亮度 `exp(-d * d * 1400.0 / (m * m))`，其中 `d` 是到星心的距离。这给出陡峭的点扩散函数，不会糊成一片。
5. 色温：按 `hash3(cell + 31.7).x` 在 `(0.78, 0.86, 1.00)`（蓝白，B/A 型）和 `(1.00, 0.86, 0.68)`（橙黄，K/M 型）之间混合，再乘 `uStarGain`。
6. **闪烁必须极慢**：`1.0 + 0.12 * sin(uTime * (0.08 + m * 0.05) + hash.x * 6.283)`。振幅 0.12、周期 50 秒以上，这是"活着"与"闪烁"的分界。

## 6. 银河带

1. 定义带平面法线 `n = normalize((0.42, 0.86, 0.29))`；
2. 到带中心的角距 `b = abs(dot(dir, n))`；
3. 带遮罩 `smoothstep(0.42, 0.04, b)`；
4. 在带内用 `fbm5(dir.xz * 2.6 + dir.y * 1.4)` 调制亮度，重映射到 `0..1`，阈值 `smoothstep(0.38, 0.92, v)`；
5. 暗云带：再叠一层 `1.0 - 0.65 * smoothstep(0.52, 0.86, fbm(dir.xz * 5.1 + (71.3, 17.9)))`；
6. 颜色在 `(0.62, 0.66, 0.82)` 与 `(0.86, 0.80, 0.70)` 之间按亮度混合，整体乘 `uMilkyWay * 0.34`。

银河**完全静止**。它是恒星背景，不参与任何动画。

## 7. 极光帷幕

四层，索引 `i = 0..3`。每层：

- 几何体：`CylinderGeometry(radius, radius, height, 256, 64, true)`，`radius = 300 + i * 46`，`height = 420 * uAltitude`，开口（无端盖），`side: THREE.DoubleSide`，`depthWrite: false`，`blending: THREE.AdditiveBlending`；
- 层相位 `phase = i * 1.37`；
- 层速度 `speed = 0.012 + i * 0.0035`（注意量级：**每秒 0.012 弧度**，一圈要 500 秒以上）。

### 7.1 顶点褶皱

对每个顶点，取其水平角 `a = atan(position.z, position.x)`，归一化高度 `h = position.y / height + 0.5`：

```
fold = fbm(vec2(a * 2.1 + phase, uTime * speed)) * 1.0
     + fbm(vec2(a * 5.3 + phase * 2.0, uTime * speed * 1.6)) * 0.45
```

沿径向位移 `radial * fold * 26.0 * uActivity * (0.35 + h * 0.65)`。
高度越高褶皱越大，这是磁力线张开的几何结果。

### 7.2 发光剖面

极光的垂直发射剖面不是均匀的，按高度分三段：

- 底缘（`h < 0.12`）：紫色 `uViolet`，强度 `smoothstep(0.0, 0.12, h) * smoothstep(0.22, 0.08, h) * 0.55`；
- 主体（`0.1 < h < 0.62`）：绿色 `uGreen`，强度 `smoothstep(0.06, 0.26, h) * smoothstep(0.96, 0.40, h)`；
- 顶冠（`h > 0.5`）：红色 `uCrimson`，强度 `smoothstep(0.46, 0.88, h) * 0.42 * uActivity`。

三段相加，不做 mix。

### 7.3 水平结构（射线）

极光的竖直条纹来自沿磁力线的电子沉降，所以**只在水平方向调制，不在垂直方向**：

```
rays = fbm(vec2(a * 9.0 + phase, uTime * speed * 0.7)) * 0.5 + 0.5
rays = smoothstep(0.30, 0.86, rays)
```

最终 alpha：`profile * rays * uActivity * (0.22 + 0.12 * i)`，再乘以视角衰减
`pow(1.0 - abs(dot(normalize(viewDir), surfaceNormal)), 1.6)`——帷幕侧看时最亮，正对时近乎透明，这是薄发光层的真实行为。

### 7.4 禁止事项

- 不要让整条帷幕整体左右平移；它只能原地褶皱和明暗变化。
- 不要出现亮度在 1 秒内翻倍的"脉动"。真实的极光爆发有，但这是背景。
- 不要用 sin 波叠加代替噪声；条纹会出现肉眼可见的周期。

## 8. 渲染器、相机、后期处理与控件

- 场景背景：`#02030a`。
- 透视相机：FOV `62`，近 `1`，远 `9000`，初始位置 `(0, 60, 420)`。
- 像素比率：`min(devicePixelRatio, 2)`。
- 色调映射：`THREE.ACESFilmicToneMapping`，曝光 `1.15`。
- 后期处理：`pass(scene, camera)` 的 `output` 加 `bloom(sceneColor, 0.62, 0.42, 0.78)`。极光靠泛光成立，强度高于海洋那套。
- OrbitControls：阻尼 `0.06`，`minDistance 120`，`maxDistance 1400`，`minPolarAngle 0.25`，`maxPolarAngle Math.PI * 0.62`，`target (0, 90, 0)`，`autoRotate = true`，`autoRotateSpeed = 0.06`。

**`autoRotateSpeed` 是 0.06，不是 0.25。** 这是海洋那套的四分之一，对应约 2.4 度/秒的四分之一，正好落在每秒屏幕宽度 1% 以内。

## 9. 活动度系统

两个 CPU 端预设，按归一化滑块 `t` 插值：

`CALM`（`t = 0`）：

- 活动度 `0.35`；
- 绿 `(0.16, 0.92, 0.50)`；
- 红 `(0.70, 0.18, 0.40)`，强度系数 `0.18`；
- 紫 `(0.34, 0.24, 0.78)`；
- 星等增益 `1.25`；银河 `0.9`。

`STORM`（`t = 1`）：

- 活动度 `1.55`；
- 绿 `(0.24, 1.00, 0.58)`；
- 红 `(0.94, 0.20, 0.46)`，强度系数 `0.62`；
- 紫 `(0.52, 0.30, 1.00)`；
- 星等增益 `0.75`；银河 `0.45`（极光亮起时星空被压暗，这是曝光的物理）。

标签：`< 0.18` -> `QUIET`；`< 0.45` -> `ACTIVE`；`< 0.75` -> `SUBSTORM`；否则 `STORM`。
滑块初始值 `32`，显示 `ACTIVE`。

## 10. 覆盖层界面与视觉设计

与 `open-sea.md` 第 10 节**完全同构**：左上角玻璃面板，`24px` 边距，`6px` 外内边距，
`26px` 圆角，核心宽 `300px`、内边距 `22px`、圆角 `20px`、背景 `rgba(8, 11, 16, 0.55)`、
`backdrop-filter: blur(24px) saturate(140%)`。

文案：

- 眉题 `REALTIME AURORA`，大写 Geist Mono `10px`，字距很宽；
- 标题 `AURORA`，`21px`，Geist Sans 500；
- 副标题 `Magnetospheric curtains · procedural starfield · spectral emission`，Geist Mono `9px`；
- 强调色 `#8fe9e4` 改为 `#7affc0`（绿线色），滑块拇指与辉光同色。

控件（**一个都不能少**）：

1. `ACTIVITY` 标签 + 实时文本标签 + `0..100` 滑块，初始 `32`；
2. `ALTITUDE` 标签 + 实时数值 + `0..100` 滑块，初始 `50`，映射 `uAltitude = 0.6 + v/100 * 1.0`；
3. `STARS` 标签 + 实时数值 + `0..100` 滑块，初始 `70`，映射 `uStarGain = 0.4 + v/100 * 1.2`；
4. 底部一行：`DRIFT` 药丸按钮（初始激活）+ 实时 FPS。

底部居中提示 `DRAG TO ORBIT — SCROLL TO ZOOM`，`768px` 以下隐藏。移动端面板改为
距顶部/左右 `14px`、核心填满宽度。

## 11. 加载与失败状态

与 `open-sea.md` 第 11 节同构：全屏 `#02030a` 加载界面，眉题 `WebGPU · Three.js · TSL`，
大字距标题 `AURORA`，`168px × 2px` 加载轨道内绿色光条水平循环，状态文字
`INITIALIZING RENDERER…`。首帧后 `0.9s` 淡出。无 `navigator.gpu` 时转为
`WEBGPU UNAVAILABLE`；初始化异常时 `INITIALIZATION FAILED` + 实际错误信息，
错误标题用暖调珊瑚色，隐藏进度条。

## 12. 动画循环与生命周期

`renderer.setAnimationLoop(frame)`。每帧：取高分辨率时间；计算增量并钳制到最多 `0.1`；
累加 `uTime`；更新阻尼控件；渲染后期处理图；每 `0.5s` 更新一次滚动 FPS；
仅在首个成功帧展示 UI 并隐藏加载界面。`document.hidden` 为真时暂停循环，
恢复时重置上一帧时间戳。尺寸变化时更新相机宽高比与渲染器尺寸，保留像素比上限。

## 13. 节奏约束（硬性）

这一节不是风格建议，是验收条件：

- **循环长度不少于 30 秒且首尾无缝。** 所有周期性量的基频必须能被 30 整除或远大于 30。
- **任何可见元素的移动速度不超过每秒屏幕宽度的 1–2%。** 具体到本场景：
  - 相机自转 `autoRotateSpeed = 0.06`；
  - 帷幕褶皱的时间尺度 `speed ≤ 0.0225`（最快一层），即一个完整褶皱周期 > 280 秒；
  - 星光闪烁周期 > 50 秒，振幅 ≤ 0.12；
  - 银河完全静止。
- **禁止快速平移、闪烁、突变。** 没有任何量可以在 1 秒内变化超过其值域的 5%。
- **判据**：盯着屏幕写两小时代码，这个背景不应该吸引你的注意力一次。

## 14. 质量、兼容性与实现约束

- 使用 WebGPU，不是 `WebGLRenderer`。
- 使用 TSL 节点函数，不是手写 GLSL 字符串。
- 不要导入星空辅助工具、天空辅助工具、着色器包或噪声纹理。
- 不要使用 `MeshStandardMaterial`；手动节点着色。
- 不要用 HTML canvas 2D、SVG、CSS 动画或视频背景。
- 线性渲染空间，交给 ACES 处理显示输出。
- 避免每帧分配内存。
- 滑块输入期间不重建材质、几何体、后期通道或控件。
- 只使用一个主动画循环。
- 所有 UI 控件有可访问标签和可键盘操作的原生输入框/按钮。
- 代码按 uniform、噪声、星场、银河、极光、场景搭建、控件、活动度、UI、动画分节。
- 产出干净完整的代码，没有 TODO、省略号、缺失导入、虚构 API 或省略的 CSS。

## 15. 验收清单

只有以下各项全部成立时，工作才算完成：

- 受支持的浏览器初始化 `WebGPURenderer` 时没有控制台错误。
- 星场是程序化晶格生成的，不是点精灵也不是纹理；缩放时星点不会变成方块或消失。
- 星点有两种色温，且 `STARS` 滑块实时改变整体星等。
- 银河带存在、有暗云结构、且完全静止。
- 四层极光帷幕可分辨，各自以不同速度和相位褶皱。
- 极光的垂直颜色分段正确：底缘紫、主体绿、顶冠红，三段相加而非混合。
- 水平射线结构存在，且**只**沿水平方向调制。
- 视角衰减正确：帷幕侧看明显比正对亮。
- `ACTIVITY` 滑块实时改变褶皱幅度、红色顶冠强度和星空压暗程度。
- `ALTITUDE` 滑块实时改变帷幕高度。
- 泛光、ACES 色调映射、阻尼、缩放限制、极角限制和自动旋转都正常工作。
- `DRIFT` 按钮准确反映自动旋转状态。
- FPS 大约每秒更新两次。
- 加载界面只在首个渲染帧之后才消失。
- WebGPU 不支持与初始化失败都有可读的错误界面。
- 尺寸调整、移动端布局、触摸控制、标签页可见性暂停/恢复、高 DPI 像素比上限都正常。
- 从允许的相机范围内看不到帷幕圆柱的上下边缘。
- 没有使用任何图像、纹理、视频、模型或隐藏的降级渲染。
- **节奏**：用 `tools/verify/verify.mjs` 量 30 秒录制，节奏 ≤ 2%/s、接缝 ≤ 3 倍普通帧间变化、无剪辑点、无黑帧。

现在实现整个网站。返回 `index.html` 和 `main.js` 的完整内容，并附上使用简单静态服务器的简要运行说明。不要提供概念性原型；提供最终的可执行实现。
