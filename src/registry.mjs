// Reserved: downloading more skins from an online source.
//
// This release ships no download server on purpose. What it does ship is the
// contract, so a registry can be added later without changing skin.json:
//
//   1. A registry is one JSON document (`index.json`) reachable over https:
//
//        {
//          "schemaVersion": 1,
//          "name": "orca-skins community",
//          "updatedAt": "2026-12-22T00:00:00Z",
//          "skins": [
//            {
//              "id": "aurora",
//              "name": { "zh": "极光", "en": "Aurora" },
//              "description": { "zh": "…", "en": "…" },
//              "author": "someone",
//              "license": "CC-BY-4.0",
//              "bases": ["dark"],
//              "background": { "opacity": 0.55, "size": "cover", "position": "center" },
//              "preview": "https://…/aurora/poster.webp",
//              "media": {
//                "poster": { "url": "https://…/aurora/poster.webp", "sha256": "…" },
//                "video":  { "url": "https://…/aurora/loop.mp4",   "sha256": "…" }
//              }
//            }
//          ]
//        }
//
//   2. `orca-skins add <registry-id>` writes a local skin.json whose source is
//      `{ "kind": "remote", "registry": "<url>", "ref": "<id>" }`.
//   3. `materialize()` fetches `media.*`, verifies `sha256`, and drops the
//      files into the same `~/.orca-skins/cache/<id>/<key>/` layout the local
//      pipeline uses, so `build` needs no change at all.
//   4. Media must already satisfy Orca's limits (see docs/orca-notes.md);
//      a registry entry that does not is rejected at add time.
//
// Sources are configured in `~/.orca-skins/sources.json`:
//
//        { "sources": [{ "name": "community", "url": "https://…/index.json" }] }
//
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { paths } from './paths.mjs'

export const REGISTRY_SCHEMA_VERSION = 1

export async function listSources() {
  try {
    const raw = JSON.parse(await readFile(join(paths.home, 'sources.json'), 'utf8'))
    return Array.isArray(raw?.sources) ? raw.sources : []
  } catch {
    return []
  }
}

export async function fetchRegistry() {
  const sources = await listSources()
  if (!sources.length) {
    return { sources: [], skins: [], note: 'no registry configured; see docs/registry.md' }
  }
  throw new Error('online skin download is not implemented in this release; see docs/registry.md')
}
