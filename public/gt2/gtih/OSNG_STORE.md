# OSNG Store API (v1, read-only)

Portable library surface for **Tegria FrontEnd** (and later **Tegria-Server**). Independent of Lexiom `/lexiom13/*` and of TRH’s `gtih.osng.listSamples()` cite path.

**Base path:** `/tegria/v1/osng-store`  
**Today’s host:** GTIH (shim over `public/osng_samples/<packageId>/`).  
**Later:** same paths on Tegria-Server; Tegria sets `OSNG_STORE_BASE_URL`.

## Principles

- **Files are source of truth** — package folder = `manifest.json` + `*.osn.yaml`.
- **Volumes are derived** — volume root = OSN with empty `graph.parent_osn_ids`; members = root + native descendants **derived** by indexing who lists the root (and descendants) in `parent_osn_ids` (`osn/0.4`). Authored `child_osn_ids` in YAML is ignored on load.
- **YAML** for raw OSN download; **JSON** for garden/volume convenience views (lean `child_osn_ids` on garden nodes are **runtime-derived**, not authoritative).
- **v1 is read-only** — no upload/edit/delete.

## Endpoints

| Method | Path | Body |
|--------|------|------|
| `GET` | `/packages` | `{ status, packages: manifest[] }` |
| `GET` | `/packages/:packageId` | `{ status, package: manifest + osn_ids }` |
| `GET` | `/packages/:packageId/osns` | `{ status, osns: [{ id, title }] }` |
| `GET` | `/packages/:packageId/osns/:osnId` | raw YAML (`Content-Type: application/yaml`) |
| `GET` | `/garden` | JSON: `{ packages, nodes, volumes, edges }` for Top-view board |
| `GET` | `/volumes/:volumeRootId` | JSON lean envelope `{ root_osn_id, nodes }` |

### Garden edges

- `kind: "native"` — parent → child (**derived** from each child’s `parent_osn_ids`)
- `kind: "standard"` — citer → cited (`standard_ancestor_osn_ids`)

### Volume open

`GET /volumes/:volumeRootId` returns only that volume’s native tree (not cited cones). Non-roots return `400`.

## Client

Tegria: `OsngStoreClient` + `OSNG_STORE_BASE_URL` (default `{GTIH_ORIGIN}/tegria/v1/osng-store`).  
Do **not** call this API from TRH; TRH keeps `GET /lexiom13/osng-samples` + propose `sample_id`.
