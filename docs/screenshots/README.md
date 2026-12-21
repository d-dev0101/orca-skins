# 预览图 / Previews

这里只放**从本项目自己的素材**渲染出来的预览图（`open-sea-*.png`）。

从 macOS 系统壁纸转码出来的预览图**不提交**：那是 Apple 的素材。
自己生成一套：

Only previews rendered from **this project's own media** (`open-sea-*.png`) live here.
Previews derived from macOS system wallpapers are **not committed** — that artwork is
Apple's. Render your own set:

```sh
node bin/orca-skins.mjs install
node tools/preview/preview.mjs --out docs/screenshots
```

`tools/preview/preview.mjs` 用的是 Orca 1.4.317 渲染进程里一模一样的 CSS 和
`<video>` 元素，所以它展示的是素材在 Orca 里会长成什么样——但它**不是** Orca 的截图。
要留证就截 Orca 本身。

`tools/preview/preview.mjs` uses the exact CSS and `<video>` element from Orca
1.4.317's renderer, so it shows how the media will sit in Orca — but it is **not**
a screenshot of Orca. For evidence, screenshot Orca itself.
