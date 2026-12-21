# 参与 / Contributing

## 加一套皮肤 / Adding a skin

新建 `skins/<id>/skin.json`。最小形式：

```json
{
  "schemaVersion": 1,
  "id": "my-skin",
  "name": { "zh": "我的皮肤", "en": "My Skin" },
  "description": { "zh": "…", "en": "…" },
  "bases": ["dark", "light"],
  "background": { "opacity": 0.6, "size": "cover", "position": "center" },
  "source": { "kind": "bundled", "image": "assets/x.webp", "video": "assets/x.mp4" }
}
```

`source.kind`：

- `bundled` — 素材在 `skins/<id>/assets/`，随仓库分发。**只收你有权分发的素材**，
  并且必须已经满足 [Orca 的限制](docs/orca-notes.md#硬限制--hard-limits)。
- `macos` — 配方，`candidates` 按顺序在本机找；必须给至少两个备选，
  并且必须写 `credit`。**不要提交任何 Apple 素材。**
- `local` — 用户导入时自动生成，不要手写进仓库。
- `remote` — 预留，见 [docs/registry.md](docs/registry.md)。

不写 `tokens` 的话，主题色会从壁纸自动取色。写了就按你写的来。

## 规矩 / Rules

1. **不提交别人的壁纸。** `guard-media` 这条 CI 就是盯这个的。
2. **内置视频 ≤ 8 MiB、≤ 60 秒、≤ 2,304,000 像素、无音轨。** CI 也会查。
3. 改了 `src/` 跑一下 `node --test test/*.test.mjs`。
4. 自动生成的主题色要保证正文对比度 ≥ 7:1，`test/theme.test.mjs` 会验。

## 本地跑一遍 / Trying it locally

```sh
node bin/orca-skins.mjs status
node bin/orca-skins.mjs build --only my-skin
node bin/orca-skins.mjs install
```

`build` 不碰 Orca，只写 `~/.orca-skins/plugin/`，可以放心反复跑。
