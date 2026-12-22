# 实测开销（进行中）/ Measured cost (in progress)

**这组数据还没有结论，不要引用。** 采集被叫停时只完成了两个条件，而且绝对值不可用：
测量期间这台机器的 Orca 里有一个 agent 会话在活动，它的渲染和合成开销远大于壁纸本身。

**No conclusion here yet; do not cite these.** Collection was stopped after two
conditions, and the absolute numbers are not usable: an agent session was active
inside this Orca throughout, and its rendering and compositing cost dwarfs the
wallpaper's.

## 已采到的 / What was collected

| 条件 | 中位 CPU（总） | 中位 CPU（GPU 进程） | 中位内存 |
| --- | --- | --- | --- |
| 无壁纸（内置主题） | 32.2% | 20.5% | 2213 MB |
| 全效档，开放海 | 3.5% | 0% | 2349 MB |

这两行**自相矛盾**：装了壁纸反而更低。原因不是壁纸，是两次采样之间聊天面板的活动量差了一个数量级
——第一次采样时会话正在流式输出，第二次时它是空闲的。这正是为什么结论只能取行间差值，
而且差值也必须在相近的会话活动下背靠背采集才有意义。

These two rows **contradict each other**: the wallpaper measures lower than no
wallpaper. The cause is not the wallpaper; it is that chat-pane activity differed
by an order of magnitude between the two samples. This is exactly why only
row-to-row deltas can be a conclusion, and why even deltas have to be collected
back to back under comparable session activity.

## 方法 / Method

`tools/perf/orca-cost.mjs`，对 Orca 整棵进程树按 Chromium 的 `--type=` 角色分组
（main / gpu-process / renderer / utility），每 10 秒一个窗口，用**累计 CPU 时间的差值**
除以墙钟算占一个核的百分比，丢掉前三分之一，取中位数。

不用 `ps -o %cpu`：在 macOS 上它是进程**生命周期的平均值**，不是瞬时值。第一版工具用了它，
结果是一段正在播放的壁纸测出来比不播还低，两个档位测出 0%。

`tools/perf/orca-cost.mjs` groups Orca's whole process tree by Chromium's own
`--type=` role and differences **cumulative CPU time** over ten-second windows,
dropping the first third and taking the median. It does not use `ps -o %cpu`,
which on macOS is an average over the process's lifetime rather than an
instantaneous reading — the first version did, and produced exactly the nonsense
described above.

## 还缺的 / Still missing

省电档、静帧档、以及全效档下窗口失焦这三个条件，还有重做的无壁纸基线——
四条都要在同一段时间内、会话活动相近的情况下背靠背采完。

Eco, still, and full-with-the-window-unfocused, plus a re-run of the no-wallpaper
baseline — all four need to be collected back to back under comparable load.

机型 / machine: 18 核 · 64 GB · Apple Silicon（采样时在用电池）
Orca: 1.4.317
日期 / date: 2026-12-22
