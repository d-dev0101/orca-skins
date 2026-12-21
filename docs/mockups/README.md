# 模拟界面图 / Mockups

**这些不是 Orca 的截图。**

壁纸是真的：就是实际构建出来的 `loop.mp4`，由 Chromium 解码，套用 Orca 渲染进程里
一模一样的 CSS（`--orca-theme-background-*`、`.theme-background-video`、veil 混合）。
但围在外面的那层界面——左侧工作区列表、中间的终端、右侧的 agent 列表——是
`tools/preview/preview.mjs` 自己画的，用来说明壁纸在一个正在工作的窗口后面读起来是什么样。
每张图右下角都有 `SIMULATED UI` 角标。

**These are not screenshots of Orca.**

The wallpaper is real: the `loop.mp4` that was actually built, decoded by Chromium under
the exact CSS Orca's renderer applies. The window around it is drawn by
`tools/preview/preview.mjs` to show how the wallpaper reads behind a working window.
Every image carries a `SIMULATED UI` badge.

真机截图在 [`../screenshots/`](../screenshots/)。
Real captures are in [`../screenshots/`](../screenshots/).

重新生成 / regenerate:

```sh
node bin/orca-skins.mjs install
node tools/preview/preview.mjs --out docs/mockups
```

从 macOS 系统壁纸或 Apple Aerial 转码出来的图一张都不提交。
No image derived from a macOS system wallpaper or an Apple Aerial is ever committed.
