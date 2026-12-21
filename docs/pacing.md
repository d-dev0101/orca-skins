# 节奏与优先级 / Pacing and priority

## 一条优先级 / One priority

**壁纸是主角，界面特效是配角。两者抢资源时先降级特效，再降级壁纸。
任何时候都不允许为了特效让空闲时的 CPU 明显上去。**

**The wallpaper is the point; the interface effects are the garnish. When they
compete, the glass degrades first and the wallpaper second. Nothing may raise
idle CPU noticeably just to look clever.**

这句话写在 `src/profiles.mjs` 和 `plugin/panel/glass.css` 的开头，不是口号：
面板的高光层在没有动静时**完全停止重绘**，省电档和 `prefers-reduced-motion` 下
连 WebGL 上下文都不创建。

## 节奏的硬约束 / The pacing budget

这是 IDE 的背景，不是屏保演示。

| 约束 | 值 |
| --- | --- |
| 循环长度 | ≥ 30 秒，首尾无缝 |
| 移动速度 | ≤ 每秒屏幕宽度的 2%（目标 1–2%） |
| 帧率 | ≤ 30fps，实际 24fps（慢放素材按比例下调） |
| 禁止 | 快速平移、闪烁、突变、可见的剪辑点 |
| 面板过渡 | 300–500ms，长缓动，不回弹不弹跳 |
| 粒子 | 缓慢漂移；壁纸在播时默认关闭 |

一条通用判据：**盯着屏幕写两小时代码，这个背景不应该吸引你的注意力一次。**
做不到就是太快了。

## 太快的素材怎么办 / When footage is too fast

不改内容，改时间。`skin.json` 里的 `slowdown` 把时间拉长，
**同时把输出帧率除以同一个倍数**，所以每一个源帧对应恰好一个输出帧——
不复制帧，也就不会出现插帧瑕疵或顿挫。

```json
{ "slowdown": 2.5 }
```

例：`macos-sonoma-graphic` 原片实测 4.96%/s，超过预算，
慢放 2.5 倍后输出 12fps，实测 1.70%/s 过线，接缝质量顺带从 37.0 dB 升到 41.4 dB。

## 省电是在编码时决定的 / Saving power is an encoding decision

运行时丢帧省不下什么，**根本不解码**才省。所以档位决定的是编码出来的东西：

| 档位 | 编码 |
| --- | --- |
| `full` | 1080p / 24fps / 30 秒 |
| `eco` | 720p / 20fps / 30 秒 |
| `still` | 不产出视频，Orca 连解码器都不会起 |

另外两条也在编码时做掉：按屏幕分辨率收窄尺寸（1080p 的屏不解更宽的源），
以及 30fps 的上限。

## Orca 自己已经做的 / What Orca already does

主题改不了播放行为，也不需要改。Orca 1.4.317 的渲染进程：

- 窗口失焦时暂停背景视频；
- 模态框或引导层打开时暂停；
- 系统要求减弱动态效果时只显示静态图；
- 解码到的分辨率或时长超过限制时退回静态图。

所以「看不见就别播」这条最大的省电措施是平台保证的，我们要做的是
**保证静态图一等公民**：每套皮肤都有 poster，`still` 档只用它。

## 运行时自动切换做不到 / Runtime switching is not possible

「电池低了自动退到静帧」没法做成自动的：Orca 的插件 API 里
`appearance.apply` 只能下发颜色，**明确拒绝背景**，没有任何方法能在运行时换主题背景。
档位是你选的、重新编码生效的，不是会自己翻的开关。

"Drop to the still when the battery is low" cannot be automatic: `appearance.apply`
publishes colours and explicitly refuses backgrounds, so nothing in the plugin API
can swap a theme background at runtime. The profile is chosen and rebuilt, not flipped.
