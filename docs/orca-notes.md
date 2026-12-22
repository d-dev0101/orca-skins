# Orca 的皮肤扩展点 / How Orca does skins

> 这份笔记记录的是调研结论，针对 **Orca 1.4.317**（Electron，macOS）。
> Research notes against **Orca 1.4.317** (Electron, macOS).

## 结论 / The short version

Orca **原生就支持动态壁纸**，只是放在主题里，没有现成的皮肤包。
一个 `contributes.themes` 的主题 JSON，除了颜色 `tokens`，还可以带一个 `background`：

Orca already supports a **moving wallpaper** — it lives inside a theme.
Besides colour `tokens`, a theme file may carry a `background`:

```json
{
  "schemaVersion": 1,
  "base": "dark",
  "tokens": { "--background": "#06202c", "--foreground": "#dceff5" },
  "background": {
    "path": "media/open-sea/poster.webp",
    "videoPath": "media/open-sea/loop.mp4",
    "opacity": 0.6,
    "size": "cover",
    "position": "center"
  }
}
```

渲染进程会把 `videoPath` 挂成一个 `<video class="theme-background-video" muted loop playsinline>`
放到 `document.body` 最前面，静态 `path` 作为 `body` 的 `background-image` 垫在下面。

Orca's renderer prepends a `<video class="theme-background-video" muted loop playsinline>`
to `document.body` and paints `path` as the `body` background underneath it.

## 硬限制 / Hard limits

视频 / video (`background.videoPath`)：

| 限制 | 值 |
| --- | --- |
| 编码 codec | H.264（推荐）、VP9、AV1 |
| 容器 container | MP4（H.264）或 WebM（VP9 / AV1） |
| 大小 size | ≤ 8 MiB |
| 时长 duration | ≤ 60 秒 |
| 最小尺寸 min | 640 × 360 |
| 最大像素 max pixels | 2,304,000（1920×1080 = 2,073,600，刚好够用） |
| 音轨 audio | 必须没有 / none |

主题文件本身 ≤ 16 KiB；整个插件 ≤ 50 MiB、≤ 2000 个文件。
渲染进程在 `loadedmetadata` 时还会再查一次像素数和时长，超了就退回静态图。

The theme file itself is ≤ 16 KiB; a plugin is ≤ 50 MiB and ≤ 2000 files.
The renderer re-checks pixels and duration on `loadedmetadata` and falls back
to the still image when a clip is out of bounds.

## 什么时候播 / When the video plays

- 窗口有焦点，并且系统没有开启「减弱动态效果」(prefers-reduced-motion)；
- 有模态框 / 引导层打开时会暂停；
- 播不了（解码失败、超限）就只显示 `path` 这张静态图。

## 要把「Background Opacity」调下来 / Lower Background Opacity

壁纸画在界面**下面**。Orca 的 `Background Opacity` 设置为 1 时，上层界面完全不透明，
壁纸看不见。调到 1 以下（0.5–0.7 比较好看）才会透出来。
插件无法替用户改这个设置：`appearance.apply` 只能下发颜色。

The wallpaper is painted **under** the UI. With Orca's `Background Opacity` at 1
the surfaces above are opaque and the wallpaper never shows. Set it below 1
(0.5–0.7 looks good). A plugin cannot change that setting for you.

## 其他试过但走不通的路 / What does not work

- **主题 token 里塞图片**：`tokens` 只收颜色值，自定义 key 直接报
  `Invalid key in record`，渐变报 `must be a color value`。
  Theme tokens take colours only.
- **运行时换壁纸**：worker 的 `appearance.apply`（`appearance:write`）可以动态下发
  一整套颜色，但显式拒绝背景——`runtime backgrounds are not supported`。
  所以「切换皮肤」只能走 Orca 自带的 设置 → 外观 主题选择器。
  `appearance.apply` publishes colours only and refuses `background`, so switching
  skins goes through Orca's own Appearance picker.
- **改 app.asar / 注入 CSS**：没必要，而且会破坏签名与自动更新。
  Patching the app bundle is unnecessary and breaks signing and updates.

## 有用的命令 / Useful commands

```sh
orca plugin validate <dir> --json     # 按 Orca 的规则校验
orca plugin install <dir> --json      # 从文件夹安装（内容型插件免授权）
orca plugin list --json               # 看装了什么
orca plugin uninstall <publisher.id>  # 卸载
orca skills get orca-plugin-authoring --reference references/manifest.md
```

内容型插件（主题 / 图标 / 语法 / 语言包）安装和启用都**不需要授权**，
因为它们不运行任何代码。本项目生成的插件就是这一类（`execution: "data"`）。

Content-only plugins need no approval because nothing runs. The plugin this
project generates is one of them (`execution: "data"`).

## 面板里踩到的两个坑 / Two traps inside a panel

这两条是在真机上才暴露出来的，代码读不出来。

Both of these only showed up in a real window.

### `plugin.request` 是位置参数 / `plugin.request` is positional

```js
// 错 / wrong — name 校验失败，面板上是一行红字
const answer = await orca.plugin.request({ name, input, timeoutMs })
return answer.output

// 对 / right — 位置参数，直接返回处理器的返回值
return orca.plugin.request(name, input, { timeoutMs })
```

类型在 `.orca/types/orca-services/index.d.ts` 的 `PluginBridgeApi` 里：
`request(name, input?, options?)`。传错了会报
`name: is 1-128 letters, digits, or . _ : -`，看起来像名字不合法，其实是参数位置错了。

The typings say `request(name, input?, options?)`. Getting it wrong reports
`name: is 1-128 letters, digits, or . _ : -`, which reads like an invalid
handler name and is actually the wrong argument shape.

### 面板 frame 不加载嵌套 iframe / A panel frame does not load a nested iframe

`<iframe src="./something.html">` 在面板里**不会加载**，没有报错，就是一个空框。
需要独立的一页就再贡献一个 panel：

An `<iframe src="./something.html">` inside a panel simply does not load. No
error, just an empty box. If you need a page of its own, contribute another
panel:

```json
{ "id": "ocean", "title": "Open Sea", "entry": "panel/ocean-stage.html",
  "ui": "html", "whenHidden": "keep" }
```

`whenHidden: "keep"` 对持有 WebGPU 设备的页面很重要，否则每次切走都要重建。

`whenHidden: "keep"` matters for a page holding a WebGPU device; without it the
device is thrown away every time the tab is hidden.

### 远端图片在面板里加载不出来 / Remote images do not load in a panel

「无网络」这条对 `<img src="https://…">` 同样成立。Apple Aerial 列表里引用
`sylvan.apple.com` 的缩略图在面板里一张都不会出现，只会走降级占位。
所以缩略图的降级链不是可选项，是必需品。

The "no network" rule covers `<img src="https://…">` too. The Apple Aerial
thumbnails referenced from `sylvan.apple.com` never appear in a panel; every row
falls back to its placeholder. The fallback is not a nicety, it is the only
thing a panel will ever show for a remote image.

### 背景不透明度藏得很深 / Background Opacity is buried

设置 → 外观里**滚不到**它。要用设置页顶部的搜索框搜「背景不透明度」，
而且它是一个 stepper 不是滑块，默认值 1。不调到 1 以下，壁纸完全看不见。

You cannot scroll to it on the Appearance page. Search the settings for
"Background Opacity"; it is a stepper, not a slider, and it defaults to 1. Until
it is below 1 the wallpaper is completely invisible.

## 不透明度：两个值，插件只能动一个

Orca 里其实有**两个**不透明度，长期被当成一个，这是面板里「壁纸显影」滑块的由来。

从 Orca 自己的渲染代码读出来的（`out/renderer/assets/App-B5k8l850.js` 与
`client-B10OFFqy.css`，1.4.317）：

```js
// 应用主题背景的函数，第二个参数是 app 设置里的那个值
P5e(j ? w : null, v)            // j = v < 1 && !_
n.style.setProperty(`--orca-theme-background-opacity`, String(e.opacity ?? 1))
n.style.setProperty(`--orca-theme-background-surface-opacity`, String(t))
```

```css
--orca-theme-background-veil: color-mix(in srgb, var(--background)
    calc(100% - var(--orca-theme-background-opacity) * 100%), transparent)
```

**一、主题自己的 `background.opacity`（插件能改）。** 它换算成一层「面纱」：按
`1 − opacity` 的比例，把主题的背景色盖在壁纸上。1 是不盖，壁纸原样。

**实测它有多大用，别高估。** 同一台机、同一套开放海浅色主题、同一个窗口，
只改这一个值，拍整窗图再取同一块纯壁纸区域量灰度：

| 壁纸显影 | 平均亮度 | 标准差（对比度） |
| --- | --- | --- |
| 0.6 | 230.5 | 6.00 |
| 0.95 | 225.8 | 7.66 |

对比度提升约 28%，肉眼看得出来，但**是「更清楚一点」，不是「从看不见到看得见」**。
原因是浅色主题的 `--background` 本来就接近白，拿 40% 的近白色盖在一片本来就发白的海上，
变化有限。深色主题下面纱是深色，差别应该明显得多——这一条**还没实测**，不要当结论。

真正决定「看不看得见壁纸」的是下面第二个值。

**二、Orca 设置里的「背景不透明度」（插件改不了）。** 它是界面表面的不透明度，
而且是个开关：`j = v < 1`，只要它等于 1，Orca 直接把背景**整个移除**，
壁纸再怎么调都不会出现。默认就是 1，所以不动它永远看不到壁纸。

### 第二个值我试过哪些路，都不行

- `orca.settings`（`settings:own`）。只能读写**插件自己声明的**设置，碰不到 Orca 的应用设置。
- `appearance.apply`。参数是 `{ expectedRevision, app, terminal }`，只有主题颜色，
  没有任何不透明度字段；它还明确拒绝 `background`。
- `commands.run`。动作是一个写死的枚举（侧栏开关、历史前进后退、重命名那些），
  里面没有任何打开设置或改设置的动作。
- 插件类型声明里全文搜 `opacity`：**0 处命中**（`orca plugin types` 生成的
  `orca-host` / `orca-worker` / `orca-frame` / `orca-services` 全部 .d.ts）。
- URL scheme。Orca 注册了 `orca://`，但全部深链只有
  `orca://bot/`、`orca://bots/share/`、`orca://pair`、`orca://plugins`、`orca://skills/share/`，
  没有指向设置页的，所以也没法用 `shell.openExternal` 跳过去。
- `orca settings` CLI：不存在这个命令。

结论：**第二个值只能用户自己在 设置 → 背景不透明度 里改一次**，插件无论如何都替不了。
面板能做的是把第一个值做成滑块（已做），并把第二个值要调到 1 以下这件事说清楚。
