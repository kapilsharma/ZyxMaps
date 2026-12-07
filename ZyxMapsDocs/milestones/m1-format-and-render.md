# M1: Format and render

Status: in progress · started Dec 7, 2026

Goal (PRD): parse `.zyxm`, validate it, and show a hand-written Thettana outline in an Obsidian view drawn with PixiJS, with export to SVG.

## Scope

| # | Item | ADR | Done when |
| --- | --- | --- | --- |
| 1 | Plugin scaffold at the repo root: manifest (`zyx-maps`, desktop only), esbuild, TypeScript, MIT license, README | 0004 | `npm run build` copies the plugin into the test vault |
| 2 | `src/engine/format/`: `.zyxm` 0.1 parser, serializer, validator, ported from the spike, plus the ADR changes: project-relative map links, `at=` on overrides, `rank` | 0002, 0006, 0007 | Round-trip, diff and error tests pass |
| 3 | `src/engine/model/`: from the parsed file to a map model (features with geometry, layers, ranks, links) | 0002 | Model tests pass on both test maps |
| 4 | `src/engine/export/svg.ts`: headless SVG renderer | 0003 | SVG snapshot test passes; the export command writes an `.svg` file |
| 5 | `src/engine/project.ts`: find a map's project (nearest folder with a `.zyxmaps` file) and resolve map links inside it | 0007 | Tests with two projects that use the same map names |
| 6 | `src/renderer/`: renderer interface and the PixiJS backend: areas, lines, points, labels with installed bitmap fonts, rank tiers with fades, zoom at cursor | 0003 | Thettana is shown in Obsidian; pan and zoom are smooth |
| 7 | `src/plugin/`: `.zyxm` files open in a Zyx Maps view (O1); source mode for the text; problems list; reload when the file changes outside the editor (A3); commands for export, check and new project | 0001, 0007 | Manual check in the test vault |
| 8 | `tools/zyxm.ts`: `zyxm check` and `zyxm render` from a terminal, for AI agents (A4) | 0003 | Runs with plain `node` |
| 9 | Test map: `ZyxMapsDocs/TestMaps/Thettana/` with a project file and a hand-written world outline | 0007 | Validates with no problems |
| 10 | Engine import rule: no `obsidian`, DOM or Pixi in `src/engine/` | 0004 | A test fails if one appears |

## Not in M1

Generation (M2), drawing tools (M3), sub-maps and zoom between levels (M4), note links and PNG export (M5). Building geometry in a worker waits for M2, because M1's hand-written maps are small.

## Decisions made while starting M1

- **Test runner:** `node --test`, with no extra dependency. Engine code is erasable TypeScript, so Node runs it directly (ADR 0004).
- **The view draws with PixiJS from the start**, not SVG (owner decision, Dec 7, 2026; PRD M1 line updated).
