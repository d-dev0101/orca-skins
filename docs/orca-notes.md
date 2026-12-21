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
