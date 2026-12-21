# 场景提示词 / Scene prompts

这些是自渲染皮肤的**规格书**。每一条都和原版 `open-sea.md` 同一密度：
每个物理/噪声常量都写死，three 版本和模块路径精确，覆盖层控件逐个列出，
最后是一份逐条可勾选的验收清单。

These are the **specifications** for the self-rendered skins. Each matches the
density of the original `open-sea.md`: every physical and noise constant is
pinned, the three.js version and module paths are exact, every overlay control
is listed, and each ends with a checklist you tick line by line.

| 提示词 | 场景 | 实现 | 皮肤 |
| --- | --- | --- | --- |
| [`open-sea.md`](open-sea.md) | 开放海 · Gerstner 涌浪 | [open-sea-skin](https://github.com/d-dev0101/open-sea-skin)（原版，MIT） | `open-sea` |
| [`aurora.md`](aurora.md) | 极光与星空 | [`scenes/aurora/`](../scenes/aurora/) | `aurora` ✅ |
| [`drift.md`](drift.md) | 缓流 · 域扭曲流场 | 未实现 / not built | — |

`drift` 的规格写好了但没有实现：这一版只发了达到 open-sea 水准的两套。
按「宁缺毋滥」，凑数的场景会拉低整个插件的观感。

`drift` is specified but not built: this release ships only the two that reach
Open Sea's standard. Under "fewer and better", a scene added to make up a number
drags the whole thing down.

## 为什么这么写

原版提示词的价值在方法：它不写「做一片好看的海」，而是把五个 Gerstner 分量的
方向、波长、陡度列成表，把 `k = 2π/λ`、`c = sqrt(9.8k)` 写成公式，把 hash 常量
`(127.1, 311.7)`、`(269.5, 183.3)` 和五次插值曲线 `f³(f(6f-15)+10)` 全部给定。
没有给模型含糊的余地，产出才稳定。

新场景沿用同一骨架——WebGPU + TSL、无构建 ES Modules、解析天空与场景共享 uniform、
PostProcessing 泛光、OrbitControls 阻尼与自动旋转、标签页可见性暂停、加载/错误界面、
FPS 显示——换掉的只是现象本身。

## 节奏（所有场景的硬约束）

这是 IDE 的背景，不是屏保演示：

- 循环不少于 30 秒，首尾无缝；
- 任何背景元素的移动速度不超过每秒屏幕宽度的 1–2%；
- 无快速平移、无闪烁、无突变；
- 极光的飘动、星空的视差、流场的涡旋都是分钟级的演化，不是秒级；
- 判据：盯着屏幕写两小时代码，它不应该吸引你的注意力一次。
