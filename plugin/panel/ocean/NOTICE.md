# 这个目录是原封不动搬过来的 / Vendored verbatim

`ocean.js`、`skin.html`、`styles.css` 和 `vendor/` 来自
[open-sea-skin](https://github.com/d-dev0101/open-sea-skin) 的 `native-dist/`，
MIT 许可。**一行都没有改。**

面板里跑的就是原项目那份实时 WebGPU 海洋引擎本身——Gerstner 涌浪、FBM 细节法线、
解析天空、TSL 泛光、OrbitControls 阻尼与 DRIFT 自动旋转、`SEA STATE` 与
`TIME OF DAY` 的 uniform——不是仿写，也不是简化版。规格见
[`prompts/open-sea.md`](../../../prompts/open-sea.md)。

`ocean.js`, `skin.html`, `styles.css` and `vendor/` come from
[open-sea-skin](https://github.com/d-dev0101/open-sea-skin)'s `native-dist/`,
MIT licensed. **Not one line is changed.**

What runs in the panel is that project's own realtime WebGPU ocean engine —
Gerstner swell, FBM detail normals, the analytic sky, TSL bloom, OrbitControls
damping and DRIFT, the `SEA STATE` and `TIME OF DAY` uniforms — not a
reimplementation and not a simplified version. Its specification is in
[`prompts/open-sea.md`](../../../prompts/open-sea.md).

`vendor/` 里还包含 three.js（MIT）和 Geist 字体（OFL），许可证原文在
`vendor/licenses/`。

`vendor/` also carries three.js (MIT) and the Geist fonts (OFL); their license
texts are in `vendor/licenses/`.

更新方式 / to refresh:

```sh
cp -R /path/to/open-sea-skin/native-dist/ plugin/panel/ocean/
rm -f plugin/panel/ocean/install-skin.sh plugin/panel/ocean/loader.js plugin/panel/ocean/README.md
```
