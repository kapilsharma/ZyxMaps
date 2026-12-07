# M1: Format and render

Status: done, waiting for the owner's manual check in Obsidian · Dec 7, 2026

Goal (PRD): parse `.zyxm`, validate it, and show a hand-written Thettana outline in an Obsidian view drawn with PixiJS, with export to SVG.

## Scope

| # | Item | ADR | Done when | Status |
| --- | --- | --- | --- | --- |
| 1 | Plugin scaffold at the repo root: manifest (`zyx-maps`, desktop only), esbuild, TypeScript, MIT license, README | 0004 | `npm run build` copies the plugin into the test vault | Done |
| 2 | `src/engine/format/`: `.zyxm` 0.1 parser, serializer, validator, ported from the spike, plus the ADR changes: project-relative map links, `at=` on overrides, `rank` | 0002, 0006, 0007 | Round-trip, diff and error tests pass | Done |
| 3 | `src/engine/model/`: from the parsed file to a map model (features with geometry, layers, ranks, links) | 0002 | Model tests pass on both test maps | Done |
| 4 | `src/engine/export/svg.ts`: headless SVG renderer | 0003 | SVG snapshot test passes; the export command writes an `.svg` file | Done |
| 5 | `src/engine/project.ts`: find a map's project (nearest folder with a `.zyxmaps` file) and resolve map links inside it | 0007 | Tests with two projects that use the same map names | Done |
| 6 | `src/renderer/`: renderer interface and the PixiJS backend: areas, lines, points, labels with installed bitmap fonts, rank tiers with fades, zoom at cursor | 0003 | Thettana is shown in Obsidian; pan and zoom are smooth | Done |
| 7 | `src/plugin/`: `.zyxm` files open in a Zyx Maps view (O1); source mode for the text; problems list; reload when the file changes outside the editor (A3); commands for export, check and new project | 0001, 0007 | Manual check in the test vault | Done |
| 8 | `tools/zyxm.ts`: `zyxm check` and `zyxm render` from a terminal, for AI agents (A4) | 0003 | Runs with plain `node` | Done |
| 9 | Test map: `ZyxMapsDocs/TestMaps/Thettana/` with a project file and a hand-written world outline | 0007 | Validates with no problems | Done |
| 10 | Engine import rule: no `obsidian`, DOM or Pixi in `src/engine/` | 0004 | A test fails if one appears | Done |

## Not in M1

Generation (M2), drawing tools (M3), sub-maps and zoom between levels (M4), note links and PNG export (M5). Building geometry in a worker waits for M2, because M1's hand-written maps are small.

## Decisions made while starting M1

- **Test runner:** `node --test`, with no extra dependency. Engine code is erasable TypeScript, so Node runs it directly (ADR 0004).
- **The view draws with PixiJS from the start**, not SVG (owner decision, Dec 7, 2026; PRD M1 line updated).

- **Ranks shown at the overview:** ranks 1 and 2 (was 1 only in the spike). Thresholds are now 1 and 2 always, 3 from 3×, 4 from 6×, 5 from 12×. Labels placed by hand default to rank 1, story markers to 2, and river, range and forest names to 3 (their lines always show).
- **Labels of areas** go at a point well inside the shape (approximate pole of inaccessibility), not at the centroid, which fell in the sea for the crescent continent.
- **Coast lines skip the map border**, so a child map's clipped outline does not draw a fake coast along its edge.

## Results

Measured with `node tools/bench/m1-check.mjs` in a sandboxed Obsidian 1.15.1 on the reference laptop (Intel Iris Xe, 60 Hz), on a throwaway copy of the vault. Report: [m1-data/m1-check.json](m1-data/m1-check.json).

| Check | Result |
| --- | --- |
| Thettana opens in the Zyx Maps view | 27 features, no problems ([overview](m1-data/thettana-overview.png), [zoomed in](m1-data/thettana-zoomed.png)) |
| Pan and zoom, 1× → 32× → 1× (719 frames) | median 16.7 ms, p95 17.0 ms, max 18.1 ms, none over 33 ms |
| Outside edit with two mistakes (A3) | Reloaded; 2 problems with codes and fixes; the rest of the map kept drawing ([screenshot](m1-data/thettana-problems.png)) |
| Mistakes fixed outside Obsidian | Reloaded; 0 problems |
| Source mode | Text with line numbers; edits save and redraw ([screenshot](m1-data/thettana-source.png)) |
| Export to SVG | `thettana.svg` written, 27 KB |
| Zyx city map (child of Thettana) | Opens; parent link resolves inside the project ([screenshot](m1-data/zyx-city.png)) |
| Project file view | Lists both maps with level and problems ([screenshot](m1-data/project.png)) |
| JS heap with the map open | 34 MB |
| Engine tests (`npm test`) | 27 pass: format round trip and diffs, validator errors, model, projects, SVG snapshots, engine import rule |
| `node tools/zyxm.ts check` / `render` | Exit 0 on the test maps; errors as `file:line:col` with exit 1 |

## Left for later milestones (found during M1)

| Item | When |
| --- | --- |
| Label collision (hide lower-ranked labels that overlap) | M3 or M5 (Should) |
| Mountain symbols grow with zoom; they should keep a screen size and get denser | M2, with generated ranges |
| Syntax colouring and completion in source mode | M3 |
| "Did you mean" for misspelled map links (ZYXM034) | M4, with sub-maps |
| Clicking a feature opens its note; backlinks (O3) | M5 |
| PNG export (E2) and `zyxm render --png` | M5 |
| Level-of-detail bands and worker-built geometry | M2, when generated maps get large |
| A complete `.zyxm` reference for AI agents (A1), replacing the spike draft | M6, kept in step with each milestone |
