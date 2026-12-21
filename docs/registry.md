# 在线皮肤源（预留）/ Online skin registry (reserved)

这一版**不下载**在线皮肤。但接口和目录约定已经定好，加一个下载站不需要改
`skin.json`，也不需要改 `build`。

This release downloads nothing. The contract is fixed, so adding a registry
later changes neither `skin.json` nor `build`.

## 1. 索引文件 / The index

一个 https 可达的 JSON：

```json
{
  "schemaVersion": 1,
  "name": "orca-skins community",
  "updatedAt": "2026-12-22T00:00:00Z",
  "skins": [
    {
      "id": "aurora",
      "name": { "zh": "极光", "en": "Aurora" },
      "description": { "zh": "…", "en": "…" },
      "author": "someone",
      "license": "CC-BY-4.0",
      "bases": ["dark"],
      "background": { "opacity": 0.55, "size": "cover", "position": "center" },
      "preview": "https://…/aurora/poster.webp",
      "media": {
        "poster": { "url": "https://…/aurora/poster.webp", "sha256": "…" },
        "video":  { "url": "https://…/aurora/loop.mp4",   "sha256": "…" }
      }
    }
  ]
}
```

`media.video` 必须已经满足 [Orca 的限制](orca-notes.md#硬限制--hard-limits)；
不满足的条目在 `add` 时就会被拒绝，而不是等到安装失败。

`media.video` must already satisfy [Orca's limits](orca-notes.md#硬限制--hard-limits);
an entry that does not is rejected at add time, not at install time.

## 2. 用户配置 / User configuration

`~/.orca-skins/sources.json`：

```json
{ "sources": [{ "name": "community", "url": "https://…/index.json" }] }
```

`orca-skins sources` 会列出来。

## 3. 本地皮肤怎么记 / How a downloaded skin is recorded

`orca-skins add <id>` 写一个普通的 `~/.orca-skins/skins/<id>/skin.json`：

```json
{
  "schemaVersion": 1,
  "id": "aurora",
  "source": { "kind": "remote", "registry": "https://…/index.json", "ref": "aurora" }
}
```

## 4. 素材落到哪 / Where the media lands

`materialize()` 下载、校验 `sha256`，然后写进和本地流水线完全一样的目录：

```
~/.orca-skins/cache/<skin-id>/<key>/poster.webp
~/.orca-skins/cache/<skin-id>/<key>/loop.mp4
~/.orca-skins/cache/<skin-id>/<key>/meta.json
```

所以 `build` 和 `install` 一行都不用改。

So `build` and `install` need no change at all.

## 5. 还没做的 / Not done yet

- 下载、校验、签名策略；
- 皮肤的更新与版本；
- 一个真的站点。

代码骨架在 `src/registry.mjs`。
