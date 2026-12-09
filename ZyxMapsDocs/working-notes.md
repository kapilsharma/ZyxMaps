# Working notes

For whoever picks up the code next, a person or a new Claude session. It covers where things are, how to check a change, and what is easy to get wrong. How generation works, step by step: [Logic.md](Logic.md). The why behind decisions is in the [ADRs](adr/), and the state of each milestone in [milestones/](milestones/). Keep this page short and current.

## Where things are

| Area | Files |
| --- | --- |
| Format | `src/engine/format/`: `parser.ts`, `validator.ts` (types, attributes, problem codes: the source of truth), `edit.ts` and `featureEdit.ts` (every text edit the tools make) |
| Model | `src/engine/model/map.ts`: `buildModel`, `Feature`, `defaultRank`, `applyEdit` |
| World and region generation | `src/engine/generate/pipeline.ts`: `generate`, `withGenerated`, `matchOverride`, `GENERATOR_VERSION`, `generatesAt`. Its steps are in the files next to it: `graph.ts`, `heightmap.ts`, `climate.ts`, `rivers.ts`, `biomes.ts`, `cultures.ts`, `settlements.ts`, `roads.ts`, `names.ts` |
| World generation adapted from Azgaar (ADR 0009) | `src/engine/generate/world/`: `index.ts` (`worldTypeFor`, `worldHeights`, `generateWorld`: Azgaar's step order), `context.ts` (the World: what Azgaar keeps in the globals `grid`, `pack`, `options`), `grid.ts`, `lattice.ts`, `heightmap.ts`, `templates.ts`, `features.ts`, `lakes.ts`, `climate.ts` (coordinates, temperature, precipitation: three short Azgaar files in one), `pack.ts`, `voronoi.ts`, `rivers.ts`, `path.ts`, `biomes.ts`, `population.ts`, `cultures.ts`, `culture-sets.ts` (Azgaar's culture sets, with the replacements decided in review of #5), `names.ts` (name generator, bases catalogue and sound rules: three short Azgaar files in one), `corpora.ts`, `toponyms.ts` (his plain "chain" naming mode), `name-bases.ts` (data written by `node tools/name-bases.mjs` from the clone: never edit it by hand), `own-bases.ts` (more invented names for our six lists, random worlds only), `settings.ts` (the `world:` section to Azgaar's options, and back to resolved lines at lock), `burgs.ts`, `states.ts`, `provinces.ts`, `routes.ts`, `development.ts`, `religions.ts`, `markers.ts` (binds the World to module variables for the length of `generate`, so its many small methods read as Azgaar's), `marker-data.ts`, `colors.ts` (colours, last, on their own random sequence), `relief.ts` (mountain and hill icons) (classic naming from Azgaar's history, commit 9db40a52, as his current naming needs the meaning layer), `utils.ts` (whose `/*!` comment carries Azgaar's full license into `main.js`); `adapter.ts` (ours) turns the result into our CellGraph, Climate, Water, Biomes, Cultures and named outlines for the steps not adapted yet. Used by `generate` for a random world (`isRandomWorld`). Each file names the Azgaar file it comes from and what changed; keep that header when editing. Azgaar's clone is at `../Fantasy-Map-Generator` |
| Format for generated worlds (ADR 0010) | Validator: `TYPES` (state, province, culture, religion), `SETTLEMENT_KINDS`, `MARKER_KINDS`, `SHOW_KINDS`, `WORLD_KEYS`; `entry` statements (`key: value`) in the parser, only valid in `world:`. Areas in parts: `|` in a point block; the model keeps the largest part in `points` and all of them in `parts` (draw with `areaParts`). `show:` is applied in `withGenerated` and left out of the cache key (`generationText`). Step 2 (`generation: locked` or `none`): `stepTwo` in `edit.ts` writes overrides without `at=`; `setWorldLines` in `lock.ts` writes the resolved `world:` lines at lock. There is no unlock |
| Drawing generated worlds (issue #9) | `style.ts`: `realmLook` (fill, edge, dash, clipped to land), `ROAD_DASH`, `roadColor`, `MARKER_SYMBOL`/`markerSymbol`; `geometry/labelpath.ts`: `realmLabelPath` and `realmLabelSize` (a state's curved name, in map units). Both renderers use them: Pixi clips realms with a land mask, the SVG with `clipPath id="realm-land"`. Rivers with `mapWidths` are drawn in map units (`riverDrawWidths`). Marker symbols are emoji drawn into a canvas texture (Pixi) or a `<text>` (SVG) |
| Bundle size | The generator is in `main.js` once, inside the worker (inlined as text). There is no main-thread fallback (removed in review of #5: desktop Obsidian always has workers, and the fallback doubled the bundle). A failed worker rejects its requests and is restarted for the next one (`src/plugin/generator.ts`). Keep plugin code from importing generator steps; importing small helpers from `pipeline.ts` is fine, as esbuild drops the rest |
| Third-party notices | `THIRD-PARTY-NOTICES.md`, written by `node tools/third-party-notices.mjs` (Azgaar's license, and every package bundled into `main.js`). Re-run it after a dependency change or more adapted code |
| City generation | `src/engine/generate/city.ts`: `generateCity` |
| Land moves and locks | `src/engine/generate/shift.ts` (`shift=`: land carries what is on it, applied in `withGenerated`); `src/engine/lock.ts` (ADR 0008: `generation: locked`, the `<map>.locked.json` snapshot, ZYXM039/040) |
| Dispatch | `src/worker/run.ts`: city maps go to `generateCity`, the rest to `generate`. The worker goes through it; tests call it directly |
| Child maps | `src/engine/submap.ts`: `inheritedStatements`, `refreshInherited` (also adds a missing section), `inheritedUpToDate`, `newSubmapText` |
| Styles | `src/engine/style.ts`: `ATLAS`, `PARCHMENT`, `styleNamed`, `cellColor`, line and river widths |
| SVG export | `src/engine/export/svg.ts`: `renderSvg`, used by embeds, exports and the CLI |
| Renderer | `src/renderer/pixi.ts` (PixiJS 8; per-renderer bitmap fonts), `camera.ts`, `levels.ts` (cross-fade maths) |
| Plugin | `src/plugin/`:<br>`main.ts` (commands and events)<br>`MapView.ts` (the view; rebuilds, generation, problems, export)<br>`MapEditor.ts` (tools, inspector)<br>`MapService.ts` (shared caches, `displayModel`, project style)<br>`LevelLink.ts` / `LevelNav.ts` (drill-down, neighbour pool, breadcrumb)<br>`LinkIndex.ts` (backlinks, renames; internal APIs)<br>`MapEmbed.ts`, `exporter.ts`, `JourneyView.ts` |
| CLI | `tools/zyxm.ts`: `check`, `render` (generates, uses the map's style), `refresh` |
| Format guide | [zyxm-for-ai.md](zyxm-for-ai.md). `tests/guide.test.ts` keeps it in step: it fails when a type or problem code is added without updating the guide |

## Checking a change

- `npx tsc --noEmit -p .` then `npm test`. Engine and renderer code that tests import must use erasable TypeScript only (no parameter properties, no enums), because Node runs it directly.
- SVG snapshots: `UPDATE_SNAPSHOTS=1 npm test` after an intended change. Look at the diff before accepting it.
- Tests and bench checks use `tests/fixtures/TestMaps/`, not the vault's `ZyxMapsDocs/TestMaps/` (those are edited by hand during review). After an intended change to a test map, change the fixture and the committed vault copy. Never commit uncommitted review edits in the vault.
- In real Obsidian: `npm run build`, then `node tools/bench/m4-check.mjs` (drill-down and frame times), `m5-check.mjs` (links, export, embeds, journeys) and `m6-check.mjs` (city generation, styles). They drive a sandboxed Obsidian on a throwaway copy of the vault and write screenshots and JSON into `ZyxMapsDocs/milestones/mN-data/`.
- Looking at an SVG: render it with the CLI, then screenshot it with headless Edge: `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --screenshot="C:/…/out.png" --window-size=1600,1000 "file:///C:/…/map.svg"`. Use forward slashes in both paths.
- The tutorial: `node tools/bench/tutorial-check.mjs` follows `ZyxMapsDocs/tutorial/` step by step (new project, describe, intent notice, new seed, lock, rename, brush, move an island, city, outside edit, problems, unlock, export) and rewrites its screenshots. Run it after any change a user would see. It ends with `PASSED: n steps` or `FAILED:` and the checks that failed (exit code 1): moving land (generated, after a coast edit, hand-drawn), coast handles, lock, the intent notice.
- When a child map's parent changes, run `node tools/zyxm.ts refresh child.zyxm`, or check with `inheritedUpToDate` against the parent as shown (generated).

## Easy to get wrong

- **Line endings:** the repo has `core.autocrlf=true`, so working files may be CRLF. Editing scripts must keep the endings or write LF; `sed` patterns with `$` miss lines ending in `\r`. A diff that only changes line endings shows as `M` in `git status` with an empty `git diff`, and needs no commit.
- **Shell patches:** python or heredoc patches mangle backslashes in code. Use the Edit tool for code that has backslashes.
- **Scratch scripts on Windows** importing repo modules need `file:///C:/…` URLs, not `C:/…` paths.
- **Generator version:** any change to what the generators produce must bump `GENERATOR_VERSION` in `pipeline.ts`, or old caches are reused. City and world results share it.
- **Inherited sections are hashed:** changing what a parent shows (generation, clipping, types inherited) makes children stale (ZYXM036). Refresh the test children (Zyx, Old Town) and check them with the bench.
- **Pixi:** bitmap fonts are global, so they are named per renderer and per style. `addChild()` with no arguments throws. Canvases are transparent outside the map; the sea behind them is the view's CSS variable `--zyx-maps-sea`.
- **Overrides** match generated features by `at=` (ADR 0006), never by id alone: ids change when the map regenerates.
- **Never change the authored model in a merge:** the view merges the same authored model more than once (at once with the last result, again when generation is done). `withGenerated` copies every feature before `applyShifts` moves it; anything new that moves or edits features there must do the same, or it is applied twice (found while walking the tutorial: a hand-drawn island's outline moved twice and left rivers behind).
- **Shifted features** (on land with `shift=`) are shown moved, but overrides are matched and applied before the shift. Any edit that writes a generated feature's position or points must subtract `f.shift` (`unshifted`); `overrideAnchor` already does.
- **Locked maps** never call the generator while their snapshot is there. Code that shows a map must go through `MapService.displayModel` (or read the snapshot like `MapView.generateFor` and the CLI), not generate on its own.
- **Plugin review rules:** no `innerHTML`, no direct `element.style` (use `setCssStyles`/`setCssProps`), no `console.log`, no default hotkeys.
- **GPL:** do not use or paraphrase Watabou's TownGeneratorOS or other GPL generators. Azgaar's generator is MIT; credit it where an idea is used.

- **A change to terrain changes every unlocked map**, the tutorial's Eldmoor (seed 48213) included. Bump `GENERATOR_VERSION`, run the tests over several seeds rather than one (a test that passed by the luck of one seed, like a lake being there, will break), and look at a few renders.

## Decisions from review not yet in an ADR

- **Line widths and scale:** lines should get thinner as you zoom out. A river or road that is a line on the world should gain real width and shape at city level, such as a rounded delta where a river meets the sea. These are for later (2026-12-08).
- **Many child maps:** a dropped frame when a neighbour map loads during a switch is acceptable. A project with 100+ child maps must never freeze or crash (2026-12-08).
- **Test maps are temporary:** a new, generated Thettana will be made for the actual story (2026-12-08).
- **Outward-facing steps wait for human review:** pushing, tags, releases, and the pull request to `obsidianmd/obsidian-releases`.
