# Architecture decision records

One file per decision, named `NNNN-short-title.md`. Once accepted, an ADR is followed. To change course, write a new ADR that supersedes the old one rather than editing it.

Status values: Proposed, Accepted, Superseded by NNNN.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-zoom-model.md) | Zoom model: nested sub-maps joined by a cross-fade | Accepted |
| [0002](0002-source-format.md) | Source format: `.zyxm` text, with SVG for export only | Accepted |
| [0003](0003-renderer.md) | Renderer: WebGL through PixiJS for editing, SVG for export and AI checks | Accepted |
| [0004](0004-code-layout.md) | Code layout: one plugin repo, engine in its own folder | Accepted |
| [0005](0005-generation-pipeline.md) | Generation pipeline and the AI constraint layer | Accepted; decisions 4–7 superseded by 0009 |
| [0006](0006-overrides.md) | Overrides: hand edits as ID-keyed edits that survive regeneration | Accepted (matching tuned in M3: lines by start, middle and end); narrowed by 0009 |
| [0007](0007-projects-in-the-vault.md) | Map projects in the vault: one folder per project | Accepted |
| [0008](0008-locked-maps.md) | Locked maps keep a snapshot of what was generated | Accepted; narrowed by 0009 (no unlock) |
| [0009](0009-azgaar-based-world-generation.md) | Generate, then lock and edit; world generation adapted from Azgaar's generator | Accepted |
| [0010](0010-format-for-generated-worlds.md) | The `.zyxm` format for generated worlds: `world:` options, states, provinces, cultures, religions, `show:` | Accepted |
| [0011](0011-sub-maps-of-generated-worlds.md) | Sub-maps of generated worlds: regions drawn again at finer detail, cities from their town | Accepted (details open to review); narrows 0001 decision 2 |

0001–0006 are based on the M0 spike: [spike/findings.md](../spike/findings.md).
