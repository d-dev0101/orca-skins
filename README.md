<div align="center">

# Orca Skins · 动态壁纸皮肤

**给 Orca 换一张会动的壁纸。**
开放海 · Apple Aerial · macOS 系统动态壁纸 · 你自己的任何图片和视频

简体中文 · [English](README.en.md)

[![license](https://img.shields.io/badge/license-MIT-138b8b)](LICENSE)

</div>

---

## 这是什么

[Orca](https://orca.dev) 的主题其实**原生支持动态壁纸**——一个主题文件可以带一张静态图
和一段循环视频，渲染进程会把视频铺在整个界面下面。只是没人做过皮肤包。

`orca-skins` 就是那个皮肤包：一个命令行工具，把壁纸转码成 Orca 能收的格式，
生成标准 Orca 插件并装进去。装完以后，皮肤出现在 **Orca → 设置 → 外观 → 主题** 里，
像切换普通主题一样切换。

这个项目是把两个已有项目聚合起来的：

| 来源 | 用到了什么 |
| --- | --- |
| [open-sea-skin](https://github.com/d-dev0101/open-sea-skin) | 「开放海」的 WebGPU 实时海洋引擎（MIT）。**整个 `native-dist/` 原封不动嵌进了面板**，一行未改；壁纸素材也是用它离线渲染的。 |
| [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | 换肤插件在 Harness 上形成的清单 / 构建 / 文档规范，被搬到了 Orca 的插件体系上。 |

详见 [致谢](#致谢)。

## 长这样

![开放海皮肤在一个模拟的 Orca 界面下面循环播放，深色；右下角有 SIMULATED UI 角标](docs/mockups/open-sea-dark-mockup.png)

![液态玻璃面板，深色，背后是开放海壁纸](docs/mockups/panel-dark-full-mockup.png)

**这两张是模拟图，不是 Orca 的截图。** 壁纸和面板都是真实代码的真实渲染——
壁纸是实际构建出来的 `loop.mp4`，面板是 `plugin/panel/` 的每一个字节由 Chromium 绘制，
里面那片海是原引擎在 WebGPU 上实时跑——但围在外面的窗口是画的。
规矩见 [docs/mockups](docs/mockups/README.md)：模拟图一律带 `-mockup` 后缀和角标，
真机截图只放在 [docs/screenshots](docs/screenshots/README.md)。

## 两个插件，按需要装

| 插件 | 做什么 | 要授权吗 |
| --- | --- | --- |
| **wallpaper-skins** | 壁纸本身。`execution: "data"`，纯内容，不运行任何代码。 | **不需要** |
| **skin-studio** | 控制面板：皮肤列表、Apple Aerial 浏览与下载、实时调开放海、省电档位。 | 需要 |

**只想要会动的壁纸，装第一个就够了，不必给任何权限。**
第二个要下载、转码、调用 `orca`，所以它会跑自己的代码，Orca 会明确问你。

## 内置皮肤

| 皮肤 | 来源 | 素材在仓库里吗 |
| --- | --- | --- |
| 🌊 **开放海 / Open Sea** | open-sea-skin 的 WebGPU 海洋，离线渲染：SEA STATE 85 的涌浪 + 黄昏 | ✅ 在（我们自己的，MIT） |
| 🌊 **开放海 · 午后 / Open Sea · Afternoon** | 同一个引擎，SEA STATE 45 的午后平静海面（**默认不启用**，见下） | ✅ 在（我们自己的，MIT） |
| 🌌 **极光 / Aurora** | 自己写的 WebGPU 场景（[`scenes/aurora`](scenes/aurora/)），离线渲染 | ✅ 在（我们自己的，MIT） |
| 🌈 **Sonoma 流光 / Sonoma Graphic** | macOS `/System/Library/Desktop Pictures/.wallpapers/Sonoma/*.mov` | ❌ 不在，装的时候从你本机读 |
| 🛰️ **航拍地球 / Aerial Earth** | macOS 已下载的 Aerial；没有就退回系统动态 HEIC | ❌ 不在，装的时候从你本机读 |

再加上 **Apple Aerial 在线源里的 127 个**，点一下就能加进来（见下）。

内置的五套里，三套的素材是我们自己的（开放海、开放海 · 午后、极光，合计约 18 MB），
两套是配方——装的时候从你本机的 macOS 壁纸现场转码，仓库里只有 `skin.json` 和一张自画的占位缩略图。

**「开放海 · 午后」默认不启用。** 它是原来的那版默认素材，留着给喜欢安静背景的人。
每套皮肤差不多要占掉 Orca 插件 50 MB 额度里的 6 MB，所以不默认装；
把它 `skin.json` 里的 `enabled` 改成 `true` 就会跟着装。

> **关于版权**：macOS 壁纸和 Apple Aerial 的版权属于 Apple。
> 这个仓库**一个 Apple 的素材文件都没有**，连缩略图都没有——
> 命令行列表里的缩略图只是 Apple 的地址，不下载；面板里因为拿不到网络，
> 由 worker 取回快照图、缩到 248 px、以 data URI 传给面板，只存在于内存和你自己的机器上。
> 转码出来的文件只存在你自己机器的 `~/.orca-skins/` 里。
> 这条规矩有两道闸：`test/skins.test.mjs` 的单测，和 CI 里的 `guard-media`。

## 装

需要 [Orca](https://orca.dev) ≥ 1.4.300、Node ≥ 20、`ffmpeg`。

```sh
brew install ffmpeg          # 没装过的话
git clone https://github.com/d-dev0101/orca-skins.git
cd orca-skins
node bin/orca-skins.mjs status      # 先自检一下
node bin/orca-skins.mjs install     # 转码 + 生成插件 + 装进 Orca
```

第一次 `install` 要转码几段视频，每段大约 1 分钟；之后走缓存，几秒就好。

装完以后，在 Orca 里：

1. **设置 → 外观 → 主题**。皮肤在「浅色主题」和「深色主题」两个下拉里，
   Orca 会把它们归成一组，标题是 **Orca Skins · 动态壁纸**。各选一套。
2. **把「背景不透明度」调到 1 以下**（推荐 **0.5**；0.75 以下都一样，见下表）。

> ⚠️ **第 2 步不做，壁纸完全看不见。** 这是最容易卡住的一步：
> 默认值是 **1**，也就是界面完全不透明，壁纸画在它**下面**，所以什么都看不到。
> 而且这个设置**在外观页上滚不到**——要用设置页顶部的搜索框搜「背景不透明度」
> （英文 Background Opacity）才跳得到，它是一个 **stepper**（带加减的数字框），
> 不是滑块。点进去把 1 改成 0.5 回车即可。
>
> 这个值等于 1 时 Orca 会把壁纸**整个移除**，所以必须调到 1 以下。
>
> 但**调到多低没有想象中重要**，实测（同一窗口、同一套开放海浅色主题，量编辑器区一块
> 纯壁纸的灰度标准差，越大越看得清）：
>
> | 背景不透明度 | 对比度 |
> | --- | --- |
> | 0.90 | 4.29 |
> | 0.75 | 7.53 |
> | 0.60 | 7.66 |
> | 0.50 | 8.27 |
> | 0.35 | 7.53 |
> | 0.25 | 7.03 |
>
> 0.90 明显偏高，壁纸发白；**0.75 一下到 0.25 之间基本没有差别**——那点上下是壁纸本身
> 在动（循环视频每帧不同）造成的噪声，不是设置的作用。所以调到 0.5 左右就够了，
> 再往下只会压正文可读性，换不来更清楚的壁纸。
>
> 插件无法替你改这个，试过的每一条路都记在
> [`docs/orca-notes.md`](docs/orca-notes.md) 里：`settings` 只能读写插件自己的设置，
> `appearance.apply` 只有颜色，`commands.run` 是写死的枚举，类型声明里搜 `opacity` 零命中，
> `orca://` 也没有指向设置页的深链。

> ℹ️ **重装插件会把主题选择重置回「内置」。** `orca-skins install` 之后要回
> 设置 → 外观 重新选一次。切换省电档位也要重装，所以同样要重选。

想要面板：

```sh
node bin/orca-skins.mjs studio install
```

它会打印 Orca 要你确认的那串授权内容，照着再跑一次带 `--approve` 的命令。
装完在右侧栏打开 **Skins** 面板。

## Apple Aerial

Apple 把 Apple TV 屏保那套航拍素材放在自己的公开 CDN 上
（`sylvan.apple.com`，就是 [JohnCoates/Aerial](https://github.com/JohnCoates/Aerial) 多年来用的那条）。
不需要 Apple 设备，**Windows 和 Linux 一样能用**。

```sh
node bin/orca-skins.mjs aerial                 # 列出全部 127 个，标出本机有没有
node bin/orca-skins.mjs aerial underwater      # 按名字或分类筛
node bin/orca-skins.mjs add "Palau Jellies"    # 注册成皮肤
node bin/orca-skins.mjs download <id|名字>      # macOS：让系统自己去下
node bin/orca-skins.mjs install
```

**macOS 上优先走系统。** macOS 自己会下载这些 aerial（你在「系统设置 → 壁纸」里选一张，
它就下了），所以我们先去 `com.apple.idleassetsd` 和 `com.apple.wallpaper` 查一遍：
本机已经有的直接用，零流量零等待，素材一直待在 Apple 自己的目录里。
没有的，`download` 会打开「系统设置 → 壁纸」让 macOS 去下，下完我们这边自动发现并注册，
不用你再回来点一次。

**没有这套机制的平台**（Windows、Linux，或者你就是想直接下）走 CDN：
一段 1080p 原片是 288 MB，所以我们**不整片下载**——
ffmpeg 直接对 https 直链做 range 流式解码，只取需要的那几十 MB，
一段 30 秒的循环大约 8 秒就转好了。

转码目标永远是 **H.264 MP4**，不是 HEVC：Apple 那边有 HEVC/HDR 档，
但能不能播不该交给用户的系统编解码器。

## 省电

壁纸是常驻播放的视频。这个项目的优先级写在代码注释和 [`docs/pacing.md`](docs/pacing.md) 里：
**壁纸是主角，界面特效是配角；两者抢资源时先降级特效。**

```sh
node bin/orca-skins.mjs power            # 看当前档位和判断依据
node bin/orca-skins.mjs power eco        # 改档位
node bin/orca-skins.mjs install --force  # 重新编码才生效
```

| 档位 | 编码出来的东西 | 界面 |
| --- | --- | --- |
| `full` 全效 | 1080p / 24fps / 30 秒 | 完整玻璃效果 |
| `eco` 省电 | 720p / 20fps / 30 秒 | 纯色半透明，不开 WebGL |
| `still` 静帧 | **不编码视频**，只有静态图 | 纯色半透明 |
| `auto` 自动 | 按核心数、内存、是否 Apple Silicon、是否用电池、是否低电量模式判断 | 同上 |

省电这件事最大的一笔是**根本不解码**，所以它在编码时就定死，而不是运行时丢帧：

- 帧率上限 30fps，实际用 24fps（慢素材再高也看不出来，每一帧都是一次解码）；
- 按屏幕分辨率收窄编码尺寸，1080p 的屏不会去解更宽的源；
- `still` 档完全不产出视频，Orca 连解码器都不会起。

**窗口看不见就暂停**这件事 Orca 自己已经做了：它的渲染进程在窗口失焦、
有模态框打开、或系统要求减弱动态效果时暂停背景视频并显示静态图。
主题改不了这个行为，也不需要改。

缓存有上限，最久未用的先删：

```sh
node bin/orca-skins.mjs cache                # 用量
node bin/orca-skins.mjs cache --cap 1024     # 改上限（MB）
node bin/orca-skins.mjs cache --clear        # 清空（下次安装会重建）
```

## 实测开销

这一节是**真机量出来的**，不是估算。

机型 18 核 · 64 GB · Apple Silicon（采样时在用电池）· Orca 1.4.317 · 2026-12-22

| 状态 | 中位 CPU（总） | 其中 GPU 进程 | 中位内存 | 说明 |
| --- | --- | --- | --- | --- |
| 无壁纸（内置主题） | 40.6% | 31.0% | 2401 MB | 基准线 |
| 全效档，壁纸播放 | 46.2% | 35.9% | 2369 MB | 比基准线多 **+5.6 个百分点** |
| 省电档，壁纸播放 | 46.3% | 36.0% | 2462 MB | 与全效基本持平，见下 |
| 静帧档（不产出视频） | 41.1% | 31.0% | 2538 MB | 与基准线**一致**，解码器根本没起 |
| 全效档，窗口失焦 | 2.7% | 0% | 2647 MB | Orca 暂停了视频 |

**怎么读这张表。** 绝对值偏高且不可直接引用：测量期间这台机器的 Orca 里有一个 agent 会话在跑，
它的界面渲染与合成占了基准线里的大部分。有意义的是**行与行之间的差值**，四条是背靠背采的、
窗口状态和会话活动尽量保持一致。

三条结论：

- **壁纸本身大约值 5 个百分点的单核**（46.2 − 40.6）。这是 1080p / 24fps 的循环在硬件解码下的代价。
- **静帧档真的不花钱**：41.1% 对基准线 40.6%，GPU 进程两边都是 31.0%。`still` 不产出 videoPath，
  Orca 连解码器都不会创建，这条验证了那个设计。
- **窗口一失焦就掉到 2.7%、GPU 归零**，是全场最大的一笔。这是 Orca 自己的行为（渲染进程在失焦时
  暂停背景视频），不是本项目做的，但它意味着后台窗口里的壁纸是真正免费的。

**省电档为什么没省到？** 720p/20fps 和 1080p/24fps 测出来一样（36.0% 对 35.9%）。
在 Apple Silicon 的硬件解码上，解码本身不是瓶颈，**全屏合成**才是，而合成的代价只取决于窗口大小，
与源分辨率无关。也就是说在这类机器上 `eco` 省的是编码时间和磁盘，不是运行时 CPU。
弱机（软解）上差距应当更明显，但我没有那样的机器可验，所以不写成结论。

**测量方法。** `tools/perf/orca-cost.mjs`：按 Chromium 的 `--type=` 把 Orca 整棵进程树分成
main / gpu-process / renderer / utility，每 10 秒一个窗口，用**累计 CPU 时间的差值**除以墙钟
得到占一个核的百分比，丢掉前三分之一再取中位数，每条采 180 秒。
**不要用 `ps -o %cpu`**：它在 macOS 上是进程生命周期的平均值，第一版工具用了它，
量出「壁纸播放比不播还低」和「两个档位 0%」这种自相矛盾的结果。

**控制变量。** 四条采样期间 `skin-studio` 面板是卸载的（它那块实时 WebGPU 海洋本身就吃 GPU），
三个档位的素材提前编码进缓存，所以采样期间没有 ffmpeg 在跑，切档只是复制文件。
背景不透明度固定在 0.6。

## 渲染引擎：不用下 400 MB

把面板里调好的参数烘焙成壁纸需要一个有 WebGPU 的浏览器。Playwright 的 Chromium 是现成答案，
也是最差的答案——为了一个多数人只按一次的按钮下载约 400 MB。

所以按下面这个顺序依次探测，每一个都**真的去要一次 WebGPU adapter**，而不是看版本号：

```sh
node tools/engine/detect.mjs
```

### 优先级

| 顺位 | 引擎 | 需要下载 | 一次重渲（864 帧 / 1080p / 24fps） |
| --- | --- | --- | --- |
| 1 | 本机已装的 **Chrome / Edge / Brave / Chromium** | 0 | 实测 **4.0 分钟** |
| 2 | **Orca 自己的浏览器** | 0 | 实测 12.2 分钟，而且目前不能用来烘焙（见下） |
| 3 | Playwright 的 Chromium | 已在缓存里则 0，否则约 400 MB | 实测约 4 分钟 |

Chrome 那条的实测拆解（2026-12-22，同一台 18 核 Apple Silicon）：整条 297.6 秒里，
抓帧 203 秒（864 帧，**0.235 秒一帧**）、编码 34 秒、预热 1 秒。另有 60 秒花在首次探测引擎上，
面板走的路径不含这一段——worker 把探测结果缓存了——所以从面板按下去是 **约 4.0 分钟**，
第一次在命令行跑是 5.0 分钟。

对比 Orca 自带的 0.85 秒一帧，快 3.6 倍，和「大约三倍」这个说法对得上。

**任何一个顺位都不会让你下 400 MB。** 第 3 顺位只在那份 Chromium 已经躺在
`~/.cache/ms-playwright` 里时才算数；没有的话它只是列出来告诉你存在这个选项和它的体积，
永远不会被自动选中。

为什么本机浏览器排在 Orca 前面：两者都是零下载，但本机浏览器快大约三倍。
慢的原因不是渲染，是**每帧要走一次 Orca CLI 往返**——实测 0.85 秒一帧，864 帧就是 12.2 分钟。
Orca 自带的那个仍然是兜底的地板：装了 Orca 就一定有它，所以**永远有一个能用的引擎**。

这一列现在三条都是这台机器上真跑出来的，没有估计值。

### 回落是静默的

探不到 Chrome 不是错误，只是换下一个。只有**所有**顺位都答不出 WebGPU 时按钮才置灰，
并写明原因。另外，答不出来和**没答**是两回事：探测超时或进程起不来会**重试一次**，
因为回落是静默的，一次偶然的超时会让机器悄悄从 Chrome 掉到慢三倍的 Orca 自带而不给任何提示。
真的回答了「没有 WebGPU」则不重试，那是个确定的答案。

### 本机实测（2026-12-22）

| 引擎 | WebGPU | 需要下载 |
| --- | --- | --- |
| **Google Chrome 159.0.8154.113** ← 选中 | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Microsoft Edge 152.0.4191.53 | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Orca 自己的浏览器 | ✓ `adapter=apple/metal-3 device=ok` | 0 |
| Playwright Chromium (chromium-1248) | ✓ `adapter=apple/metal-3 device=ok` | 0（已在缓存里） |

### 驱动库：playwright-core，不是 playwright

仓库依赖 `playwright-core`（约 14 MB 下载 / 16 MB 解包，125 个文件）。它只是驱动，
**不带任何浏览器，也不会下载任何浏览器**——它驱动的是上面探测到的、本机已有的那个 Chromium。

这和 `playwright` 是两个包：`playwright` 装的时候会去取浏览器，那正是我们要避开的 400 MB。
`playwright-core` 不会。看到依赖里有 playwright 字样时请看清是哪一个。

Orca 的插件只能加载自己目录里的文件，所以 `orca-skins studio build` 会把这个库复制进面板插件
（插件因此约 32 MB，Orca 的上限是 50 MB / 2000 文件）。

### 想固定用某一个

设环境变量，值是上表的 id 或者类别（`browser` / `orca` / `playwright`）：

```sh
ORCA_SKINS_ENGINE=orca   node tools/engine/detect.mjs   # 固定用 Orca 自带
ORCA_SKINS_ENGINE=chrome node tools/engine/detect.mjs   # 固定用 Chrome
```

指定的那个用不了时**不会报错**，仍然按上面的顺序回落，并在面板里写明「指定的 X 不可用，已回落到 Y」。

面板会在按钮上方写明将要使用哪一个和预计耗时——写的是探测真正选中的那个，不是写死的名字；
一个都探测不到时按钮置灰并说明原因，不会点了没反应。

## 面板

面板是 `skin-studio` 这个插件，装上以后在 Orca 右侧栏。

**界面风格**是「液态玻璃」：毛玻璃底、边缘 Fresnel 高光、列表项 hover 时一次折射扫光、
按钮长缓动的按压反馈、以及一层极慢的高光漂移。参考了
[liquid-glass](https://github.com/bilalgursen/liquid-glass)（MIT）的观感，
但**没有用它的代码**——它是 React 19 + Tailwind v4 + shadcn registry 经打包器消费的，
而 Orca 的面板没有构建步骤、也不能 import 裸包名。实现是我们自己写的
（`plugin/panel/glass.css`、`plugin/panel/glass.js`）。

性能上它是让路的那一方：`backdrop-filter` 只作用在面板自己的小面积上，不做整窗模糊；
高光是**一块共享的 WebGL 画布**，没有动静就停止重绘；省电档和
`prefers-reduced-motion` 下整套退回纯色半透明，连 WebGL 上下文都不创建。

**开放海在面板里是实时的。** `plugin/panel/ocean/` 是原项目 `native-dist/` 的原样拷贝，
`ocean-stage.html` 只负责提供引擎要找的那些元素 id，并且**不带 `?skin=1`** 加载它，
所以引擎跑在完整模式，自己把控件接上去：

- `SEA STATE` 0–100，映射 `0.25 + v/100 × 1.5`
- `TIME OF DAY` 0–100，带 `DUSK` / `GOLDEN HOUR` / `AFTERNOON` / `MIDDAY` 四个标签
- `DRIFT` 自动旋转开关、实时 FPS
- 拖拽轨道旋转、滚轮缩放、阻尼 0.06、极角限制

也就是说原版里能调的，面板里一个不少，而且是原版自己的绑定。

### 壁纸显影（面板里就能调）

面板「Orca Skins」那一块有一个**壁纸显影 / Wallpaper strength** 滑块。

Orca 会按 `1 − 这个值` 的比例，把主题的背景色盖一层在壁纸上。所以值越高壁纸越清楚，
1 是完全不盖。**推荐 0.85–0.95**，内置皮肤默认 0.9（原来是 0.6）。

实测提升是**有限的**。深浅两套主题各量一次（同一条窄带、同样口径）：

| 主题 | 壁纸显影 | 平均亮度 | 对比度（标准差） | 占平均的比例 |
| --- | --- | --- | --- | --- |
| 浅色 | 0.60 | 230.5 | 6.00 | 2.6% |
| 浅色 | 0.95 | 225.8 | 7.66 | 3.4% |
| 深色 | 0.60 | 49.0 | 5.25 | 10.7% |
| 深色 | 0.95 | 58.6 | 6.95 | **11.9%** |

绝对提升两边差不多（+28% 和 +32%），但**最后一列才是眼睛看到的东西**：
深色下壁纸的起伏占背景亮度的 11.9%，浅色下只有 3.4%，差 3.5 倍。

所以一条比滑块更有用的建议：**想让壁纸一眼看得出来，用深色主题。**
浅色界面是白的，面纱也是白的，整幅画面都压在高亮区里，波纹的明暗差会被白底吃掉——
这是浅色主题的固有限制，不是某个值没调对。

**「完全看不见壁纸」则几乎总是上面那个「背景不透明度」还停在 1。**

改完按「应用」重建主题生效。注意重建会重装主题，Orca 的主题选择会回到内置，
需要再去 设置 → 外观 里选回来。

这和上面那个「背景不透明度」是**两个不同的值**：那个是 Orca 的应用设置，管界面表面、
而且等于 1 时会直接关掉壁纸，插件碰不到；这个是主题自己的值，插件能改。

### 应用为壁纸

面板里把海调成你要的样子，按「应用为壁纸」，它就在本机把那一组参数渲成循环片，
注册成一套叫「开放海（自定）」的皮肤并装好，之后到 设置 → 外观 里选它即可。

- **不会卡住面板。** 烘焙要几分钟，所以 worker 立刻返回一个任务号，之后用事件汇报进度，
  面板全程可用，按钮本身变成「取消」。
- **可取消。** 取消是立刻生效的，已经渲的帧直接丢掉，不会动你当前的主题。
- **失败说人话。** 探不到能烘焙的引擎、引擎中途起不来、ffmpeg 不在，都会把原因写在面板上，
  而不是让按钮点了没反应。
- **参数从实时预览那一面板取。** 「Open Sea」标签页里的 SEA STATE / TIME OF DAY / DRIFT
  就是烘焙用的值——所见即所得。


## 导入你自己的壁纸

```sh
node bin/orca-skins.mjs system                 # macOS：列出本机的系统壁纸
node bin/orca-skins.mjs import --system 11     # 按序号或名字导入
node bin/orca-skins.mjs import ~/Movies/x.mp4  # 任意图片或视频
node bin/orca-skins.mjs import ~/Pictures/x.heic
node bin/orca-skins.mjs remove <id>
node bin/orca-skins.mjs install
```

图片变成静态皮肤；视频和多帧 HEIC（macOS 的「动态桌面」）变成动态皮肤——
多帧 HEIC 会被拼成一段在各个时段之间缓慢交叉淡变的循环。
素材本身不会被复制，只记一条路径，每次 `build` 现场转码。

`system` 和 `--system` 是 macOS 专有的；其他平台上它们会说明原因并指向 `aerial`，而不是报错。

## 平台支持

| | macOS | Windows | Linux |
| --- | --- | --- | --- |
| 内置开放海皮肤 | ✅ | ✅ | ✅ |
| Apple Aerial 在线源 | ✅ | ✅ | ✅ |
| 让系统自己下载 aerial | ✅ | — | — |
| 读本机 macOS 系统壁纸 | ✅ | — | — |
| 导入任意图片 / 视频 | ✅ | ✅ | ✅ |
| 面板与实时开放海 | ✅ | ✅ | ✅ |

非 macOS 上少掉的两行都是 macOS 独有的系统机制，不是没做：那些平台没有
`idleassetsd`，也没有壁纸设置面板可跳。

## 节奏与验证

这是 IDE 的背景，不是屏保演示。硬约束写在 [`docs/pacing.md`](docs/pacing.md)：
循环不少于 30 秒且无缝，任何元素的移动不超过每秒屏幕宽度的 1–2%，不许有快速平移、
闪烁或突变。判据是：盯着屏幕写两小时代码，它不应该吸引你的注意力一次。

这些不是靠眼睛判断的：

```sh
node tools/verify/calibrate.mjs   # 先标定指标本身
node tools/verify/verify.mjs      # 再量每一段片子
```

`calibrate.mjs` 用已知答案的片段（静止、1%/2%/5% 匀速平移、纯渐变、居中缩放、旋转）
验证测量方法本身；`verify.mjs` 量格式、循环接缝、节奏、有没有剪辑点和黑帧，并拼出
contact sheet。细节见 [`docs/verification.md`](docs/verification.md)。

## 命令一览

| 命令 | 做什么 |
| --- | --- |
| `status` | 自检：ffmpeg、orca、皮肤数、档位、机器、缓存 |
| `list` | 列出所有皮肤，以及本机能不能用 |
| `system [关键字]` | 列出本机的 macOS 壁纸（macOS） |
| `aerial [关键字] [--refresh]` | Apple Aerial 清单，标出本机是否已有 |
| `add <id\|名字>` | 把一个 aerial 注册成皮肤 |
| `download <id\|名字>` | 让 macOS 自己去下载它（macOS） |
| `import <文件>` / `import --system <n>` | 导入 |
| `remove <id>` | 删掉导入的皮肤 |
| `build` / `install` / `uninstall` | 生成 / 安装 / 卸载壁纸插件 |
| `studio build` / `studio install` / `studio uninstall` | 面板插件 |
| `power <full\|eco\|still\|auto>` | 省电档位 |
| `cache [--clear] [--cap MB]` | 缓存 |
| `sources` | 在线皮肤源 |

加 `--json` 得到机器可读输出。

## 它到底做了什么

```
skins/<id>/skin.json          配方：叫什么、从哪读、主题色、背景参数、慢放倍数
        │
        ├─ ffmpeg 转码 ────► ~/.orca-skins/cache/<id>/<hash>/
        │                      poster.webp   静态图（省电档和播不了时显示）
        │                      loop.mp4      无缝循环（H.264，无音轨，≤8MB，30 秒）
        │
        ├─ 生成 ──────────► ~/.orca-skins/plugin/        execution: "data"
        │                      orca-plugin.json + themes/ + media/
        │                              └─ orca plugin install ──► Orca
        │
        └─ 组装 ──────────► ~/.orca-skins/studio/        execution: "trusted-worker"
                               plugin/ 的拷贝 + src/ 拷到 worker/lib/
                                       └─ orca plugin install ──► Orca
```

## 以后的「在线下载更多皮肤」

Apple Aerial 是这套机制的第一个内置源。接口和目录约定见
[`docs/registry.md`](docs/registry.md) 和 `src/registry.mjs`，
自己加一个源只要写 `~/.orca-skins/sources.json`。

## 重新渲染「开放海」

素材已经在仓库里了，一般不用重跑：

```sh
npm i -D playwright && npx playwright install chromium
node tools/ocean/render.mjs --from /path/to/open-sea-skin --seconds 36
```

它用虚拟时钟驱动原项目的 WebGPU 海洋，逐帧截图，再编码成无缝循环。
极光用同一条管线，场景在 [`scenes/aurora`](scenes/aurora/)：

```sh
node tools/scene/shot.mjs   --scene scenes/aurora --at 0,10,20,30   # 看一眼
node tools/scene/render.mjs --scene scenes/aurora --name aurora     # 烘焙
```

烘焙时会关掉相机自转（只在临时拷贝里改一行，原项目文件不动），
因为 30 秒里那圈缓慢的轨道旋转回不到起点，循环必然有切痕；
面板里的实时预览保留原样的 DRIFT。

移植忠实度的逐帧比对见 [`docs/comparisons`](docs/comparisons/README.md)。

## 已知限制

- **插件不能替你切主题。** Orca 的 `appearance.apply` 只能下发颜色，明确拒绝背景，
  所以切换必须走 设置 → 外观。
- **Background Opacity 要自己调**，同样的原因。
- **烘焙要本机装了 Chrome、Edge 或 Chromium。** Orca 自己的浏览器能答 WebGPU 探测，
  但它是一个已经在跑的 Electron 应用，不是一个能被拉起来的 Chromium 二进制，所以不能用来烘焙。
  探不到可烘焙的引擎时按钮置灰并说明。仍然不需要下 400 MB。
- **需要 ffmpeg。** macOS 自带的 `avconvert` 没法一次做到裁剪、限码率和去音轨。
- **多帧 HEIC 的分辨率受 ffmpeg 限制**（tile grid 常常只解到 1024 px），
  静态图会优先用 `sips` 取全分辨率。
- **模拟界面一律标注。** 真机截图在 [`docs/screenshots`](docs/screenshots/)；
  凡是 Orca 外壳由我们画出来的都放在 `docs/mockups/`，文件名带 `-mockup` 后缀，
  图里还渲了一条标识条。
- **一个 Orca 插件最多 50 MB / 2000 个文件，而每套皮肤差不多就是一条 6 MB 的视频。**
  四套内置加上几套自己加的 Aerial，再加一次烘焙产物，就会顶到上限。
  `orca-skins build` 会在产出之后自己量，超了就带着每套皮肤的体积报错，直说该停用哪一套，
  而不是等到 `install` 被 Orca 以一句字节数拒掉。
- **Orca 升级可能改限制。** 都记在 [`docs/orca-notes.md`](docs/orca-notes.md)。
- **macOS 上没有 CI 保障。** CI 的 Linux 任务（Node 20/22/24）和 guard-media 是阻塞的、
  每次都跑；**macOS 任务是不阻塞的**（`continue-on-error`），因为这个仓库的 macOS runner
  一直排队到被取消，一个步骤都没跑起来过。也就是说 macOS 专有的那些代码路径
  （系统壁纸发现、跳系统设置、`sips` 取帧）**只靠本机手测，没有自动化覆盖**。
  改这些路径时请在真机上验。
- **面板里不能直接引用远端图片**（已绕开，不影响使用）。面板的 CSP 是
  `img-src data: blob:`，session 又挂了一道回环代理，所以 `<img src="https://…">` 一定是空的。
  Apple Aerial 的缩略图因此改走 worker：worker 取回 Apple 的快照图、用 ffmpeg 缩到 248 px、
  以 data URI 发给面板。Apple 没有快照的那些资产（确实有一批 404），
  则从本机已下载的视频里抽一帧顶上。**列表里每一行现在都是真实画面。**

## 致谢

- [**open-sea-skin**](https://github.com/d-dev0101/open-sea-skin) — 「开放海」的
  WebGPU 实时海洋引擎（MIT）。`plugin/panel/ocean/` 是它 `native-dist/` 的原样拷贝，
  一行未改，见那里的 `NOTICE.md`。规格书在 [`prompts/open-sea.md`](prompts/open-sea.md)。
- [**deepseek-harness**](https://github.com/deepseek-ai/deepseek-harness) — DeepSeek
  Harness 本体；open-sea-skin 作为它的插件所形成的清单、构建与文档规范，
  是这个项目在 Orca 上的模板。
- [**liquid-glass**](https://github.com/bilalgursen/liquid-glass)（MIT）— 面板视觉风格的参考。
  没有使用它的代码，原因在上面「面板」一节。
- [**JohnCoates/Aerial**](https://github.com/JohnCoates/Aerial) — 多年来记录 Apple
  aerial CDN 的那条路。
- [**three.js**](https://threejs.org)（MIT）与 **Geist** 字体（OFL），随海洋引擎一起。
- **Apple** — macOS 系统壁纸与 Aerial 素材。只在本机读取与转码，不随本仓库分发。
- **Orca** — 主题里的 `background.videoPath` 本来就在，这个项目只是第一个用它的皮肤包。

## 许可

[MIT](LICENSE)。
`skins/open-sea/assets/*` 是本项目自己渲染的，同样是 MIT。
`plugin/panel/ocean/` 来自 open-sea-skin（MIT）及其依赖（three.js MIT、Geist OFL）。
任何从你本机系统壁纸或 Apple 服务器转码出来的文件，版权属于其原作者，不在本许可范围内。
