# Zyx Maps

Open-source (MIT), desktop-only Obsidian plugin that generates and hand-draws fantasy maps, from world level down to city and district level. Maps are saved as `.zyxm` text files in the vault.

## Source of truth

- `ZyxMapsDocs/prd.md` — product requirements. Read it before any non-trivial work.
- `ZyxMapsDocs/adr/` — architecture decisions, one file each as `NNNN-short-title.md`. Once an ADR is accepted, follow it; propose a new ADR rather than silently going against one.
- `ZyxMapsDocs/spike/` — M0 spike brief, findings and draft `.zyxm` syntax.
- `ZyxMapsDocs/working-notes.md` — where things are, how to check a change, what is easy to get wrong, and decisions from review not yet in an ADR. Read it before changing code.
- `ZyxMapsDocs/Logic.md` — how a map is generated, step by step, with where each step is in the code. Keep it in step when generation changes.
- `ZyxMapsDocs/zyxm-for-ai.md` — the `.zyxm` format reference (kept in step by `tests/guide.test.ts`).
- `ZyxMapsDocs/tutorial/` — the user tutorial (start at `HOME.md`). Keep it in step with the plugin: see Rules.

All docs live in `ZyxMapsDocs/`, never in a `docs/` folder.

If the PRD, an ADR and the code disagree, stop and ask rather than guess.

## Current phase

**M6 City generation and polish in progress** (6.1–6.4 done; acceptance passed except the plugin review; the tutorial is being walked through for feedback; publishing waits for human review). Status and decisions per milestone: `ZyxMapsDocs/milestones/`. ADRs 0001–0010 are accepted; 0009 (generate, then lock and edit; world generation adapted from Azgaar's MIT code) and 0010 (the format for generated worlds) are being implemented through GitHub issues #2–#13. The M0 spike code was removed in M6 (it is in the git history); its findings stay in `ZyxMapsDocs/spike/`.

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
- Every change to a feature, tool, command, key or default updates the tutorial (`ZyxMapsDocs/tutorial/`, and `tools.md`) in the same change; then run `node tools/bench/tutorial-check.mjs`, which walks it in Obsidian and refreshes its screenshots.
- The project is AI-generated and human-guided, and shared that way on GitHub. Claude does not commit: it leaves its changes in the working tree, and the human reviewer tests them and commits when they work. Claude never creates git tags. Ask before pushing, merging into `main` or anything else outward-facing. Updates to the tutorial, docs and memory still come with every change.
