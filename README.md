<div align="center">

# Orca Skins · 动态壁纸皮肤

**给 Orca 换一张会动的壁纸。**
开放海 · macOS 系统动态壁纸 · 你自己的任何图片和视频

简体中文 · [English](README.en.md)

[![license](https://img.shields.io/badge/license-MIT-138b8b)](LICENSE)

</div>

---

## 这是什么

[Orca](https://orca.dev) 的主题其实**原生支持动态壁纸**——一个主题文件可以带一张静态图
和一段循环视频，渲染进程会把视频铺在整个界面下面。只是没人做过皮肤包。

`orca-skins` 就是那个皮肤包：一个命令行工具，把壁纸转码成 Orca 能收的格式，
生成一个标准 Orca 插件并装进去。装完以后，皮肤就出现在 **Orca → 设置 → 外观 → 主题** 里，
像切换普通主题一样切换。

这个项目是把两个已有项目聚合起来的：

| 来源 | 用到了什么 |
| --- | --- |
| [open-sea-skin](https://github.com/d-dev0101/open-sea-skin) | 「开放海」的 WebGPU 实时海洋引擎（MIT）。本项目用 `tools/ocean/render.mjs` 把它离线渲染成循环视频。 |
| [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | 换肤插件在 Harness 上的清单 / 发布 / 文档规范，被搬到了 Orca 的插件体系上。 |

详见 [致谢](#致谢)。

## 长这样

![开放海皮肤在一个模拟的 Orca 界面下面循环播放，深色；右下角有 SIMULATED UI 角标](docs/mockups/open-sea-dark-mockup.png)

**这是一张模拟图，不是 Orca 的截图。** 壁纸是真的——就是实际构建出来的 `loop.mp4`，
由 Chromium 解码，套用 Orca 1.4.317 渲染进程里一模一样的 CSS；但围在外面的那层界面是
`tools/preview/preview.mjs` 画的，用来说明壁纸在一个正在工作的窗口后面读起来是什么样。
规矩见 [docs/mockups](docs/mockups/README.md)：模拟图一律带 `-mockup` 后缀和角标，
真机截图只放在 [docs/screenshots](docs/screenshots/README.md)。
macOS 系统壁纸和 Apple Aerial 的图一张都不提交，装完自己跑一下就能看到。

## 内置三套皮肤

| 皮肤 | 来源 | 素材在仓库里吗 |
| --- | --- | --- |
| 🌊 **开放海 / Open Sea** | open-sea-skin 的 WebGPU 海洋，离线渲染 | ✅ 在（我们自己的，MIT） |
| 🌈 **Sonoma 流光 / Sonoma Graphic** | macOS 自带 `/System/Library/Desktop Pictures/.wallpapers/Sonoma/*.mov` | ❌ 不在，装的时候从你本机读 |
| 🛰️ **航拍地球 / Aerial Earth** | macOS 自带 Aerial 航拍视频；没下载过就退回系统动态 HEIC | ❌ 不在，装的时候从你本机读 |

> **关于版权**：macOS 自带壁纸的版权属于 Apple。
> 这个仓库**一个 Apple 的素材文件都没有**，只有「去哪读、怎么转码」的配方（`skins/*/skin.json`）。
> 转码出来的文件只存在你自己机器的 `~/.orca-skins/` 里，不会被提交、也不会被分发。
> `test/skins.test.mjs` 里有一条测试专门盯着这件事。

## 装

需要 macOS、[Orca](https://orca.dev) ≥ 1.4.300、Node ≥ 20、`ffmpeg`。

```sh
brew install ffmpeg          # 没装过的话
git clone https://github.com/d-dev0101/orca-skins.git
cd orca-skins
node bin/orca-skins.mjs status      # 先自检一下
node bin/orca-skins.mjs install     # 转码 + 生成插件 + 装进 Orca
```

第一次 `install` 要转码两段 macOS 视频，大概 3–4 分钟；之后走缓存，几秒就好。

装完以后，在 Orca 里：

1. **设置 → 外观 → 主题**，选一套 `开放海 · Open Sea（深色）` 之类的条目；
2. 把同一页的 **Background Opacity 调到 1 以下**（0.5–0.7 比较好看）。
   壁纸画在界面**下面**，不调这个就看不见——这是 Orca 的行为，插件改不了。

<a id="switch"></a>

## 切换皮肤

就在 **设置 → 外观 → 主题** 里切。每套皮肤有深色和浅色两个条目，
Orca 自己的「跟随系统」也照常工作。

## 导入你自己的壁纸

### 从本机的 macOS 系统壁纸导入

```sh
node bin/orca-skins.mjs system                 # 列出本机能用的系统壁纸
node bin/orca-skins.mjs import --system 11     # 按序号导入
node bin/orca-skins.mjs import --system "Palau Jellies"   # 或者按名字
node bin/orca-skins.mjs install                # 重新生成并安装
```

`system` 会扫这三个地方：

- `/System/Library/Desktop Pictures/.wallpapers/<合集>/*.mov` — Sonoma 这类动态壁纸
- `/Library/Application Support/com.apple.idleassetsd/Customer/4KSDR240FPS/*.mov` — Aerial 航拍（名字从 `entries.json` 读）
- `/System/Library/Desktop Pictures/*.heic` — 多帧「动态桌面」，会被拼成一段昼夜渐变的循环

### 从任意文件导入

```sh
node bin/orca-skins.mjs import ~/Movies/my-loop.mp4
node bin/orca-skins.mjs import ~/Pictures/wall.heic
node bin/orca-skins.mjs install
```

图片会变成静态皮肤；视频和多帧 HEIC 会变成动态皮肤。
素材本身不会被复制，只记一条路径，每次 `build` 现场转码。

### 删掉

```sh
node bin/orca-skins.mjs remove palau-jellies
node bin/orca-skins.mjs install
```

## 命令一览

| 命令 | 做什么 |
| --- | --- |
| `orca-skins status` | 自检：ffmpeg、orca CLI、皮肤数、是否已安装 |
| `orca-skins list` | 列出所有皮肤，以及本机能不能用 |
| `orca-skins system [关键字]` | 列出本机的 macOS 壁纸 |
| `orca-skins import <文件>` | 导入本机图片 / 视频 |
| `orca-skins import --system <序号或名字>` | 导入一张 macOS 系统壁纸 |
| `orca-skins remove <id>` | 删掉导入的皮肤 |
| `orca-skins build [--force] [--only a,b]` | 只生成插件目录，不安装 |
| `orca-skins install` | 生成 + 校验 + 装进 Orca |
| `orca-skins uninstall` | 从 Orca 卸载 |
| `orca-skins sources` | 在线皮肤源（本版预留） |

加 `--json` 得到机器可读输出。

## 它到底做了什么

```
skins/<id>/skin.json          配方：叫什么、从哪读、主题色、背景参数
        │
        ├─ ffmpeg 转码 ────► ~/.orca-skins/cache/<id>/<hash>/
        │                      poster.webp   静态图（播不了视频时显示）
        │                      loop.mp4      无缝循环（H.264，无音轨，≤8MB）
        │
        └─ 生成 ──────────► ~/.orca-skins/plugin/
                               orca-plugin.json    execution: "data"
                               themes/<id>-<base>.json
                               media/<id>/…
                                   │
                                   └─ orca plugin install ──► Orca
```

- 视频会被切成**无缝循环**：结尾交叉淡入回开头，Orca 循环播放时看不到接缝。
- 多帧 HEIC 会被拼成一段在各个时段之间缓慢交叉淡变的循环。
- 主题色默认从壁纸里取色生成，并保证正文对比度 ≥ 7:1；也可以在 `skin.json` 里手写。
- 生成的插件是 `execution: "data"`（纯内容），**安装不需要任何授权**，也不运行代码。

Orca 这边的细节、限制、以及试过但走不通的路，都记在
[`docs/orca-notes.md`](docs/orca-notes.md)。

## 以后的「在线下载更多皮肤」

这一版不做下载站，但接口和目录约定已经定好了，见
[`docs/registry.md`](docs/registry.md) 和 `src/registry.mjs`。
加下载站不需要改 `skin.json`，也不需要改 `build`。

## 重新渲染「开放海」

素材已经在仓库里了，一般不用重跑。要重跑的话：

```sh
npm i -D playwright && npx playwright install chromium
node tools/ocean/render.mjs --from /path/to/open-sea-skin
```

它用虚拟时钟驱动 open-sea-skin 的 WebGPU 海洋，逐帧截图，再用 ffmpeg 编码成无缝循环。

## 已知限制

- **只在 macOS 验证过。** 转码和插件生成本身跨平台，但系统壁纸发现是 macOS 专有的。
- **插件不能替你切主题。** Orca 的 `appearance.apply` 只能下发颜色，明确拒绝背景，
  所以切换必须走设置页。
- **Background Opacity 要自己调。** 同上，插件改不了这个设置。
- **需要 ffmpeg。** 系统自带的 `avconvert` 不足以同时做裁剪、限码率和去音轨。
- **多帧 HEIC 的分辨率受 ffmpeg 限制**（tile grid 常常只解到 1024 px），
  静态图会优先用 `sips` 取全分辨率。
- **Orca 升级可能改限制。** 都记在 `docs/orca-notes.md`，对着改就行。

## 致谢

- [**open-sea-skin**](https://github.com/d-dev0101/open-sea-skin) — 「开放海」的 WebGPU 实时海洋引擎（MIT）。
  本项目没有 vendor 它的代码，而是用 `tools/ocean/render.mjs` 指向一个 checkout 离线渲染素材。
- [**deepseek-harness**](https://github.com/deepseek-ai/deepseek-harness) — DeepSeek Harness 本体；
  open-sea-skin 作为它的插件所形成的清单、构建与文档规范，是这个项目在 Orca 上的模板。
- **Apple** — macOS 系统壁纸。只在本机读取与转码，不随本仓库分发。
- **Orca** — 主题里的 `background.videoPath` 本来就在，这个项目只是第一个用它的皮肤包。

## 许可

[MIT](LICENSE)。
仓库里的 `skins/open-sea/assets/*` 是本项目自己渲染的，同样是 MIT。
任何从你本机系统壁纸转码出来的文件，版权属于其原作者，不在本许可范围内。
