# 截图 / Screenshots

**真机截图。** 这些是 macOS 上一个真正的 Orca 窗口里截下来的，用
`orca computer get-app-state` 和 `orca plugin shot`，不是合成也不是示意。

**Real captures.** Taken from an actual Orca window on macOS with
`orca computer get-app-state` and `orca plugin shot`. Nothing here is composed
or simulated.

## 这个仓库是公开的：只收裁过的图

规矩，和 guard-media 那条「先打开看一眼再登记」是同一个道理：

- **不收整窗图。** 只收壁纸本身、或者插件界面的局部。一个 Orca 窗口里会有聊天内容、
  左侧的 bot 名字、项目名、底部状态栏的用量数字——这些都是机器主人的东西，不该随仓库发出去。
- **加图之前先打开看一眼**，确认里面没有上面这些。看不出来就裁掉，裁完说明不了原本要说明的事
  就重拍。
- 确认完再把文件名写进 `ALLOWED.txt`，CI 只放行登记过的。

这一节里的图都按这条重裁过一遍：01/04 只留编辑器背景那一条（白底对海面），
06 只留壁纸和 Open Sea 面板，02/03/05/07/09/10/11 切掉了底部带用量数字的状态栏。

This repository is public, so it takes **cropped captures only** — the wallpaper itself or
part of the plugin's UI, never a whole window. A whole Orca window carries chat content,
the owner's bot and project names, and usage figures in the status bar. Open an image and
look before adding it, crop what should not ship, and if the crop no longer shows what the
image was for, take it again. Then list it in `ALLOWED.txt`; CI only passes listed files.

| 文件 | 是什么 |
| --- | --- |
| `01-before-no-wallpaper.png` | 切换前，编辑器背景那一条：主题还是「内置」，背后是白的 |
| `02-settings-appearance.png` | 设置 → 外观，主题、浅色主题、深色主题那几个入口 |
| `03-theme-list.png` | 主题下拉打开：Orca 把我们的皮肤归在「Orca Skins · 动态壁纸」一组，六套各带色卡 |
| `04-after-open-sea-wallpaper.png` | 切换后，同一条位置：浅色主题设为「开放海 · Open Sea（浅色）」，海透过半透明界面出现。和 01 并排看就是这个插件做的全部事情 |
| `05-panel-open-sea-live.png` | skin-studio 的 Open Sea 面板：原引擎在 WebGPU 上实时跑，SEA STATE 45、TIME OF DAY AFTERNOON、DRIFT、实时 FPS 都是它自己的控件 |

| File | What it is |
| --- | --- |
| `01-before-no-wallpaper.png` | Before, a strip of the editor background: the theme is still "built-in", so it is plain |
| `02-settings-appearance.png` | Settings → Appearance, with the theme pickers |
| `03-theme-list.png` | The theme dropdown open: Orca groups the skins under "Orca Skins · 动态壁纸", six of them, each with a swatch |
| `04-after-open-sea-wallpaper.png` | After, the same strip: light theme set to Open Sea and the sea shows through. Side by side with 01 that is the whole of what this plugin does |
| `05-panel-open-sea-live.png` | skin-studio's Open Sea panel: the original engine running live on WebGPU, with its own SEA STATE, TIME OF DAY, DRIFT and FPS |

模拟图在 [`../mockups/`](../mockups/)，文件名带 `-mockup`，图里有角标。两者不混放。

Mockups live in [`../mockups/`](../mockups/), named `*-mockup.png` and badged. The two are kept apart.

## 渲染引擎在面板里的三种样子 / The engine, three ways

| 文件 | 状态 | 怎么来的 |
| --- | --- | --- |
| `20-panel-engine-chrome.png` | 探到 Chrome，按钮可用，写明「将使用：Google Chrome……一次重渲约 4 分钟」 | 这台机器的真实探测结果 |
| `23-panel-orca-only.png` | 只有 Orca 自带：按钮置灰，说明它能跑 WebGPU 但不能用来烘焙 | **人为构造**：把 worker 那份 `detectEngines` 临时改成只返回 Orca，截完就还原 |
| `22-panel-no-engine.png` | 一个都探不到：按钮置灰，红字说明 | **人为构造**，同上，返回空列表 |

三张都是 `orca plugin shot` 从真实面板渲出来的，界面没有一个像素是画的——但后两张的**引擎状态**
是构造出来的，因为这台机器上四个引擎全都能用，不构造就拍不到失败态。构造只动了已安装的那份
副本，仓库里的源码没有改过，截完用 `orca-skins studio build` 还原并复验过探测恢复正常。

`22` 那张比真实情况更极端一点：真机上探不到任何引擎时，列表里仍会有一条「Playwright 未安装」，
面板会顺带给出安装提示；这里返回的是空列表，所以没有那句提示。

## 壁纸显影 0.6 对 0.95 / Wallpaper strength

`61-strength-ab.png`，左 0.6，右 0.95。同一台机、同一套开放海浅色主题、同一个窗口，
中间只改了这一个值然后重建重装、重新选回同一套主题（每次都确认过下拉里选中的确实是
「开放海 · Open Sea（浅色）」——第一次做这组图时它选中的是我测试烘焙留下的
「开放海（自定）」，两张根本不是同一张壁纸，那组作废了）。

裁的是编辑器右侧一条纯壁纸的窄带，没有聊天内容和侧栏，因为这个仓库是公开的。

量出来：0.6 平均亮度 230.5、标准差 6.00；0.95 平均亮度 225.8、标准差 7.66。
对比度高约 28%。**看得出来，但远没有「从看不见到看得见」那么夸张**，
别拿这组图去证明超出它的结论。

## 背景不透明度 0.90 对 0.35 / Background Opacity

`62-bgopacity-ab.png`，左 0.90，右 0.35。同一窗口、同一套主题，只改 Orca 设置里那个值。
裁的还是那条纯壁纸窄带，不含聊天内容。

这是 owner 当初那条「透明度不够，看不出来背景」的正面回答，但结论和当时的猜测不一样：

| 背景不透明度 | 对比度（灰度标准差） |
| --- | --- |
| 0.90 | 4.29 |
| 0.75 | 7.53 |
| 0.60 | 7.66 |
| 0.50 | 8.27 |
| 0.35 | 7.53 |
| 0.25 | 7.03 |

**0.75 到 0.25 之间基本没有差别。** 那点上下是壁纸本身在动（循环视频每帧不同）带来的噪声。
也就是说 owner 原来的 0.6 早就在「全效区」里了，再往 0.35、0.25 调并不会让海更清楚——
真正还压着画面的是主题自己的那层面纱（我们原来默认 0.6），以及这套海本身就偏白。

## 开放海换默认素材 / Open Sea's new default

`63-opensea-variants.png`，从左到右：旧 45/55 浅色、新 85/12 浅色、旧 45/55 深色、新 85/12 深色。
同一条窄带、同一个壁纸显影值（0.95），只换素材和主题。

选型是按数字选的，不是按观感。先离屏渲了六组参数各一帧，量灰度标准差——**六组几乎一样**
（32.9%–35.8%），说明灰度对比度根本分不出高下，因为每组都是「天空压海面」同样的结构。
真正能分出来的是颜色：

| 参数 | 平均 RGB | 饱和度 | 与浅色界面底色的距离 |
| --- | --- | --- | --- |
| 45/55（旧默认） | 125,145,153 | 0.232 | 180.3 |
| 85/55 | 124,145,152 | 0.235 | 181.2 |
| **85/12（新默认）** | 147,130,119 | **0.274** | 197.8 |
| 85/30 | 137,134,134 | 0.183 | 191.4 |
| 95/20 | 143,129,122 | 0.238 | **198.6** |
| 70/35 | 135,137,140 | 0.172 | 186.4 |

装进 Orca 以后实测：

| | 旧 45/55 | 新 85/12 |
| --- | --- | --- |
| 深色，对比度占平均亮度 | 11.9% | **17.2%**（+45%） |
| 浅色，与界面底色的距离 | 31.8 | **39.0**（+23%） |
| 浅色，灰度对比度 | 3.4% | 3.5%（基本没动） |

**深色下赢得多，浅色下只赢一点**，和「浅色主题会把壁纸洗淡」那条结论是一致的。

节奏和接缝都重验过，没有因为调高海况就变躁：新素材局部运动 1.747%/秒，比旧的 1.953%/秒
还慢一点，两者都在 1–2% 的要求内；接缝处的变化是普通帧间变化的 0.91 倍（旧的是 1.03 倍），
也就是循环点比普通一帧还平滑。
