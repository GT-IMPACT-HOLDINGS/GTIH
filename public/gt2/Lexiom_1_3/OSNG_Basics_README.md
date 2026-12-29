# OSNG Basics — Filenames as Graph Structure

An **Outcome Specification Node (OSN)** is a human-owned semantic source file. An **OSN Graph (OSNG)** is those nodes plus their relationships to each other and to evidentiary artifacts. This note describes the **filename conventions** that make those relationships readable from the filesystem alone.

Every live `*.osn.yaml` at or below this `Lexiom_1_3` directory opens with the same YAML comment header summarizing OSN fields and `graph.*` linking. The runtime discovers these files recursively, so domain subdirectories such as `Branding/` may organize cohesive OSN subgraphs without changing graph semantics. Treat that header and this README as a pair: the header is the in-file primer; this README is the filesystem-facing map (including evidence-artifact naming).

## OSN identity

Each live node is stored as:

```text
{hierarchical.path}.{unique_id}.osn.yaml
```

Inside the file, `id` and `file_name` match the stem (without `.yaml`), for example `OrgStandard.ProductX.UX.a1000003.osn`.

Directory placement is organizational rather than semantic. A node may live at the
`Lexiom_1_3` root or in any nested directory; native links use `graph.parent_osn_ids`
across directory boundaries. New nodes canonized through the runtime are stored
beside their primary parent.

Dot-separated **path segments** before the unique id encode ancestry. A child’s stem extends its parent’s path by one origin leaf, then adds a new unique id. From filenames alone you can sketch hierarchy:

```text
OrgStandard.a1000001.osn
└── OrgStandard.ProductX.a1000002.osn
    ├── OrgStandard.ProductX.UX.a1000003.osn
    └── OrgStandard.ProductX.CodeShape.a1000004.osn
```

## Schema versions (native graph)

| `schema_version` | Native graph in `*.osn.yaml` |
| --- | --- |
| `osn/0.2` | Legacy finished shape (optional `title`). |
| `osn/0.3` | Adds required display `title`. **Legacy dual-write:** some writers still fill both `parent_osn_ids` and `child_osn_ids`. Lexiom 1.3 / TRH / Hanuman may continue emitting 0.3 dual-write until a later migration phase. |
| **`osn/0.4`** | **Uni-sided native graph (current for Tegria package writes).** |

### `osn/0.4` rule (normative)

- Native edges are stored **only** on the descendant: `graph.parent_osn_ids` (child → parent / ancestor).
- **`graph.child_osn_ids` is forbidden as an authored field** under 0.4 — it must be absent or `[]`. Parent→child pointing in YAML is **not** part of the standard.
- Runtimes that need children **derive** them by indexing who lists whom in `parent_osn_ids` (sibling order = stable id sort).
- Prefer `graph.parent_osn_ids` when they disagree with path prefixes; use prefixes as a fast map of a well-formed tree.
- Volume roots remain nodes with empty `parent_osn_ids`.

Readers (Tegria, OSNG Store) **strip/ignore** any non-empty authored `child_osn_ids` on load so legacy 0.3 dual-write packages still open correctly.

## Standard ancestors (secondary inheritance)

`graph.standard_ancestor_osn_ids` names **secondary** inheritance edges — influence from another thematic trunk without becoming a second native parent.

- Standard-ancestor edges are **not** native parent→child lists. Do not invent native children from standard citations.
- Native plane (plane zero) remains the primary-parent chain via `parent_osn_ids[0]`.
- Two-node **reciprocal** standard-ancestor pairs are allowed (visited-set on compile). Live: ProductLexiom ↔ RealizeProductLexiom, BrandLexiom ↔ RealizeBrandLexiom.
- Lexiom 1.3 live example: ProductLexiom inherits AccessControl (under WebAppSecurity) and RealizeProductLexiom as secondary ancestors while remaining a native child of GT Philosophy; BrandLexiom cites RealizeBrandLexiom:

```text
GT_Philosophy.a1000001.osn
├── ProductLexiom.a1000002.osn
│     standard_ancestor_osn_ids → AccessControl; RealizeProductLexiom (reciprocal)
│     compilation_scope: self_and_approved_descendants  ← subtree only
└── BrandLexiom.a1000005.osn
      standard_ancestor_osn_ids → RealizeBrandLexiom (reciprocal)
      compilation_scope: self_and_approved_descendants  ← subtree only

WebAppSecurity.a1000100.osn          ← plane name WebAppSecurity (eldest root)
└── AccessControl.a1000101.osn       ← layout trunk S for ProductLexiom’s additional plane
    ├── Authentication.a1000103.osn
    └── Authorization.a1000104.osn

Realization.a1000200.osn            ← plane name Realization (eldest root; not a compilation root)
├── RealizeProductLexiom.a1000201.osn
│     standard_ancestor_osn_ids → ProductLexiom (reciprocal)
│     compilation_scope: self_as_axis_center
└── RealizeBrandLexiom.a1000202.osn
      standard_ancestor_osn_ids → BrandLexiom (reciprocal)
      compilation_scope: self_as_axis_center
```

**Compilation scopes are literal** (no silent graph-root-parent or standard-ancestor prefix):

- `self_only` — the clicked node only
- `self_and_approved_descendants` — the clicked node + recursive native children
- `self_plus_parent_context` — the clicked node + direct native parents
- `self_as_axis_center` — axis + native descendants + native ancestors (parents only); each cited standard ancestor C contributes its **cone**: C + C’s native descendants + C’s native ancestors (parents only) + the cone of every standard ancestor C cites, recursively. Reciprocal citations use a visited-set. Do not take siblings or uncles of a shared ancestor.

**Additional-plane convention:** when a plane is entered through a Focus OSN’s own `standard_ancestor_osn_ids` link to `S` (not inherited by walk-up from native parents), treat **`S` as that plane’s layout trunk** for surrounding-tree display (ancestor column ending at `S`, peers = children of `S` plus grafted inheritors). The **plane name** is always the origin-leaf of the **eldest root** of `S`’s native primary-parent chain (e.g. link to AccessControl → plane name `WebAppSecurity`). Native-plane naming likewise uses the eldest OSN on the Focus primary-parent chain. The PlaneShift shadow companions native ancestors only when the Focus OSN itself declares alternate links.

## Evidentiary artifacts

An OSN declares inspection contracts under `success_evidences` (`evidence_id`, `kind`, …) but does **not** embed the demo file path. Artifacts are named so the link is recoverable:

```text
{osn.file_name}.{evidence_id}.{version}.{extension}
```

Example: `OrgStandard.ProductX.UX.a1000003.osn.sev.ux.screenshot.v2.png`

- **OSN stem** — the segment ending in `.osn` points at `{stem}.yaml`.
- **evidence_id** — usually begins with `sev.` and matches that OSN’s `success_evidences`.
- **version** — e.g. `v1`, `v2` (newer preferred when both exist).
- **extension** — follows `kind` (`TEXTUAL_SNIPPET` → `.md` / `.js` / `.txt`; `SCREEN-SHOT` → image; `VIDEO-CLIP` → video; derivative `markdown_brief` → `.md`).

Given only an artifact name, split on the `.osn.` / `sev.` / `vN` pattern to recover which OSN requested it and which evidence slot it fills. Given only an OSN file, list evidence files whose names start with that OSN’s `file_name`.

## Quick checklist

1. Recursively list live `*.osn.yaml` below `Lexiom_1_3/` → nodes; exclude `*.tomb.osn.yaml`.
2. Nest by path prefix → candidate tree; confirm with `graph.parent_osn_ids` (derive children; do not trust authored `child_osn_ids` on 0.4).
3. Parse evidence filenames → edges from nodes to artifacts.
4. For filename conventions and evidence linkage detail, keep this README open beside any OSN header.

## Full-screen expositions

Lexiom 1.3 offers two full-screen graph expositions from the left-panel toggle:

1. **Side view** — indented native trees (legacy classical full-graph).
2. **Top view** (OSNG Garden) — radial plants colored per thematic plane (green→purple spectrum); ProductLexiom and BrandLexiom are their own plants; solid native arrows (including short stems between plant trunks); dashed `standard_ancestor` stems with arrowheads at both ends; reciprocal pairs as one dash-dot stem; plant centers keep packed radii from overlapping; origin-leaf labels follow zoom LOD. See [`Lexiom_1_3_OSNG_Garden_UX_Spec_1_0.md`](Lexiom_1_3_OSNG_Garden_UX_Spec_1_0.md).

## Build plugins (related)

When compiling an OSNG branch into a delivered artifact via an external agent, see [`BuildPlugins/Lexiom_1_3_Build_Plugin_Contract_1_0.md`](BuildPlugins/Lexiom_1_3_Build_Plugin_Contract_1_0.md) and the document / software-coding plugin companions in that folder. Build plugins treat `graph.*` as the authoritative traversal order and must not write OSN YAML.

## Bud (post-build bloom pointer)

After a successful Virtualized Agent Loop run (primary SUD + readable evidence collection), Lexiom/GT3 may write an optional top-level **`bud`** object onto the **requesting** compilation-root OSN. Agents must never invent or write `bud` during prepare or the CA loop. See [`Lexiom_1_3_Center_Playfield_Build_Artifact_Review_UX_Spec_1_0.md`](Lexiom_1_3_Center_Playfield_Build_Artifact_Review_UX_Spec_1_0.md).
