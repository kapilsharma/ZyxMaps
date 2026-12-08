# Zyx Maps

Open-source (MIT), desktop-only Obsidian plugin that generates and hand-draws fantasy maps, from world level down to city and district level. Maps are saved as `.zyxm` text files in the vault.

## Source of truth

- `ZyxMapsDocs/prd.md` — product requirements. Read it before any non-trivial work.
- `ZyxMapsDocs/adr/` — architecture decisions, one file each as `NNNN-short-title.md`. Once an ADR is accepted, follow it; propose a new ADR rather than silently going against one.
- `ZyxMapsDocs/spike/` — M0 spike brief, findings and draft `.zyxm` syntax.

All docs live in `ZyxMapsDocs/`, never in a `docs/` folder.

If the PRD, an ADR and the code disagree, stop and ask rather than guess.

## Current phase

**M6 City generation and polish in progress** (6.1 city generator, 6.2 parchment style and 6.3 AI guide done). Status and decisions per milestone: `ZyxMapsDocs/milestones/`. ADRs 0001–0007 are accepted. Spike code in `spike/` is throwaway: port only what `ZyxMapsDocs/spike/findings.md` lists, then remove it.

## Planned layout

From ADR 0004. The repo root is the plugin root, because Obsidian's community directory reads `manifest.json` from the root.

```
CLAUDE.md  manifest.json  package.json  README.md  LICENSE
ZyxMapsDocs/        docs (PRD, ADRs, spike, journey); also the test Obsidian vault
  prd.md
  adr/
  spike/
src/                plugin code (from M1)
  engine/           map model, .zyxm format, geometry, generators; no Obsidian, DOM or Pixi imports
  renderer/         renderer interface + PixiJS backend; no Obsidian imports
  worker/           worker entry (generation, triangulation)
  plugin/           Obsidian views, commands, settings, file I/O
tests/              Node tests; fixtures/TestMaps: the test maps as committed (copy changes there)
tools/              bench harness, zyxm CLI
spike/              M0 spike, throwaway
```

## Commands

| Task | Command |
| --- | --- |
| Build (type-check, bundle, copy into the test vault) | `npm run build` |
| Engine tests | `npm test` (`node --test`; set `UPDATE_SNAPSHOTS=1` to rewrite SVG snapshots after an intended change) |
| Check or render a map | `node tools/zyxm.ts check <file>`, `node tools/zyxm.ts render <file> -o out.svg` |
| Check the plugin in real Obsidian | `node tools/bench/m1-check.mjs` … `m5-check.mjs` (sandboxed Obsidian on a throwaway vault copy, with the test maps from `tests/fixtures`; write `ZyxMapsDocs/milestones/m1-data/` … `m5-data/`) |

## Rules

- Desktop only: `isDesktopOnly: true` in the manifest.
- No network calls at runtime and no telemetry.
- Dependencies must have MIT-compatible licenses. Never copy GPL code. Credit reused algorithms (for example, Azgaar's Fantasy Map Generator, which is MIT).
- Keep `src/engine/` free of Obsidian imports.
- Test maps for every milestone: Thettana (world) and Zoey Nyxx's city (city and district).
- The project is AI-generated and human-guided, and shared that way on GitHub. Claude may commit its work without asking (end messages with the Co-Authored-By line). Ask before pushing, merging into `main` or anything else outward-facing.
