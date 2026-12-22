# 实测开销的原始数据 / Raw performance samples

**结论在主 README 的「实测开销」一节**，这里只放原始采样和被取代的早期数据。

**The conclusions are in the main README.** This folder keeps the raw samples and
the superseded early attempts.

## 当前有效的一组 / The current set

`F1-no-wallpaper`、`F2-full`、`F3-eco`、`F4-still`、`F5-full-unfocused`，
2026-12-22 背靠背采集，每条 180 秒。采样期间 `skin-studio` 面板已卸载、
三档素材预先编码进缓存（采样期间没有 ffmpeg 在跑）、背景不透明度固定 0.6。

## 已作废 / Superseded

`A-*`、`B-*`、`C-*`、`D-*`、`E-*`、`M-*`、`R-*` 这些行**已被取代，不要引用**。

它们是两次失败的尝试：

1. 第一版工具用 `ps -o %cpu`，那在 macOS 上是进程**生命周期的平均值**不是瞬时值，
   量出「壁纸播放比不播还低」和「两个档位 0%」。
2. 第二次方法对了，但采样跨越了会话活动差一个数量级的两段时间
   （聊天面板一次在流式输出、一次空闲），所以行间不可比。

两次都留在 `orca-cost-raw.json` 里，作为「为什么这组数要这样采」的记录。

Both failures are kept in `orca-cost-raw.json` as the record of why the current
set is collected the way it is.

机型 / machine: 18 核 · 64 GB · Apple Silicon · Orca 1.4.317
