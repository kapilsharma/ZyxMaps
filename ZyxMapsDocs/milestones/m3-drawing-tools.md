# M3: Drawing tools

Status: in progress · started Dec 7, 2026

Goal (PRD): land brush, rivers, stamps, roads, labels, selection, undo; hand edits survive regeneration (D1–D8).

Rules from the ADRs:
- Every change made on the map is a small edit to the `.zyxm` text, never a rewrite of the file (ADR 0002). Undo and redo work on those text edits (ADR 0006).
- Changing a generated feature writes an override with its `at=` position (ADR 0006). The author's own features are edited in place.
- Engine code stays free of Obsidian and the DOM (ADR 0004): text edits, hit-testing and geometry tools live in `src/engine/` and are tested in Node.

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 3.1 | Select and edit | Text-edit engine (set an attribute, move points, replace a feature's points, delete, add a feature to a layer, add or update an override); hit-testing; selection highlight; an inspector to rename, re-rank and delete; drag to move; undo and redo of map edits; edits to generated features written as overrides with `at=`; generated content kept on screen while the next generation runs | Done |
| 3.2 | Lines | Draw rivers (taper; optional snap to flow downhill) and roads, paths and sea routes by type (D2, D4); freehand strokes simplified; edit the points of a line or area | Done |
| 3.3 | Land and water brush | Paint land and water (D1), merged with the shapes under it by polygon operations; the same brush for forests and districts | Done |
| 3.4 | Stamps and scatter | Mountains, hills and forests as stamps and scatter brushes (D3); custom stamp sets as SVG files in the project (D8) | Done |
| 3.5 | Labels and regions | Place labels, including along a curve (D6); borders and named regions (D5, Should) | Done |
| 3.6 | Acceptance | Hand edits survive regeneration on Thettana: edit, change the seed or intent, regenerate, check every edit (the experiment ADR 0006 asks for) | |

## Decisions made during M3

- **The cache key ignores overrides of generated features** (`edit generated.…` and `delete generated.…`), blank lines and the section header, since these change only what is shown after generation. Renaming, moving or deleting a generated feature therefore reuses the cached result instead of generating again. Overrides of the author's own features stay in the key, because they are applied before generation.
- **Map gestures:** a click selects (or clears) and dragging empty map pans. Dragging the selected feature moves it, committed as one edit on release; until then it is only previewed. Delete or Backspace deletes, Escape clears the selection, Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes. The map must have keyboard focus (clicking it gives it focus).
- **Where an edit goes** (ADR 0006): the author's own features change in place (`x=`, `y=`, `name=`, `rank=`, their block of points, or the whole statement on delete). Generated features get `edit generated.<type>.<n>(at="x,y", …)` or `delete generated.<type>.<n>(at="x,y")`, where `at=` is where the feature was when it was edited, so the override finds it again after regeneration. Features inherited from a parent map refuse edits with a message.
- **Moving a feature that generation placed for a name** (a settlement with hints, or a landmass asked for by shape) writes its coordinates into the file, which makes it hand-placed from then on. Its hints stay in the file.
- **Undo history** is per view and per file, up to 200 edits, and is cleared when another file opens in the view. Typing in source mode keeps CodeMirror's own history.
- **Shared points are never changed:** overrides are applied to copies, never to the cached generation result. A test caught overrides moving the cached settlement itself, which would have moved it again on every redraw.
- **Validator:** `edit` and `delete` may name `generated.<type>.<n>` without the feature being listed in the file. Only the type is checked.

- **Drawing tools** (slice 3.2): a toolbar on the map with Select (V), River (R) and Road (O). In a drawing tool, a drag draws freehand. Single clicks add points; Enter or a double-click finishes, and Escape cancels the line, or leaves the tool when there is none. A right or middle drag pans; the wheel zooms as always.
- **Freehand strokes are simplified** with Douglas–Peucker at 1.5 screen pixels, so the file gets a few points, not hundreds.
- **New lines go into a layer by type:** rivers into `water`, roads into `roads` (created when missing, before `overrides:`). Each gets a fresh id (`river_1`, `road_2`) and no name, so generation names it in the local culture's sound like any other unnamed feature. Roads carry their `kind` (highway, road, path, sea route).
- **Flow downhill** (D2): with the option on, a click on land makes a river that runs down the terrain to the sea. The view builds a 256-column height grid from the generated terrain (nearest land cell), fills its depressions with a priority flood so every cell drains, and follows the water down. The path is simplified and smoothed like generated rivers.
- **Points of a line or area** show as handles on the selected feature when they are at least 10 px apart on screen on average, and at most 400 of them. Drag a handle to move the point; Alt-click it to remove it (a line keeps 2 points, an area 3). Generated features get an override with the new points.
- **Hand-drawn rivers taper** from 0.4 to their `width=` (default 1.2), like generated ones (slice 2.3).

- **The brush joins shapes with polygon operations, not a raster** (slice 3.3). The plan was to paint on a raster and trace it back into a coastline. Tracing again would also smooth the coast away from the stroke and lose hand-drawn detail, so the stroke instead becomes a polygon (a disc per point, joined along the path) and is combined with the shapes it touches: union to paint, difference to erase. This uses [polygon-clipping](https://github.com/mfogel/polygon-clipping) 0.15.7 (MIT; its dependencies robust-predicates, Unlicense, and splaytree, MIT), added to the engine's list of allowed libraries.
- **Brush** (B): targets Land, Water, Forest and Clear forest (on city and district maps also District and Clear district). Alt paints the opposite target. The size is in screen pixels (4–120; `[` and `]` change it), so the brush feels the same at any zoom. A stroke is one edit and one undo step. Nothing is painted past the edge of the map.
- **What a stroke changes:** painting land joins every landmass it touches. The largest keeps its id and the others are merged into it (removed). Land painted in open sea becomes a new `landmass_N` in the `terrain` layer, unnamed, so generation names it. Painting water cuts landmasses. A piece cut off becomes a new landmass, and water painted inside land becomes a lake (`lake_N is sea(kind=lake)`), or grows a lake it touches. Land painted over a lake shrinks or removes it. The author's shapes get new points; generated ones get an override with points (ADR 0006).
- **Drawn islands keep the generated world.** Until now, any hand-drawn landmass made generation start from plain sea instead of a template, so one painted island would have wiped a generated world. Now a world counts as drawn by hand only when its drawn land covers at least 8 % of the map and no landmass is asked for without points. Thettana is unchanged. Generator version 0.2.1.
- **Stamps are a new feature type, `stamp`** (slice 3.4): one symbol at a group of points, so a scattered forest is one statement with a block of points, not a line per tree:
  `stamp_1 is stamp(symbol=mountain, size=24):` followed by its points. `size` is the symbol's height in map units; each symbol varies by ±15 %, hashed from its position, so it looks hand-placed and is the same every time. Built-in symbols: mountain, snowy-mountain, hill, volcano, tree, pine, palm and reeds. They are drawn as vector shapes, identical in the editor and the SVG export, with lower symbols drawn in front. An unknown built-in symbol is error ZYXM035, with a suggestion. `symbol` and `set` take a bare word or quoted text. Stamp groups show at every zoom, like range lines. They get no generated name, but the author can name one (rank 3 by default).
- **Custom stamp sets are SVG files** (D8): `stamps/<set>/<symbol>.svg` in the project folder, used as `stamp(set=desert, symbol=dune)`. The PRD said "possibly drawn in zyxd"; Zyxd and most drawing tools export SVG, so SVG is the common ground and needs no Zyxd renderer here. The editor lists a project's sets under "Your stamps", turns each file into a 256 px texture, and redraws it when the file changes. The SVG export embeds the file. A missing file falls back to the built-in symbol of the same name, or a ring.
- **Stamp tool** (S): a click places one symbol; a drag places a row along the stroke, spaced at 0.8 of the symbol's height, as for a mountain range. With *Scatter*, a drag spreads symbols over the brush area, at least 0.8 heights apart and never on top of other stamps. A scatter that starts on land keeps to land. Alt-drag erases the symbols under the brush. New symbols join the author's group of the same symbol, set and size if it has a symbol within 4 heights, and otherwise start a new group in the `stamps` layer. A selected group shows a ring per symbol: drag one to move it, or Alt-click it to remove it.
- **Placing stamps never regenerates the map:** the cache key leaves out stamp statements (with their points) and layer header lines, since generation reads neither.
- **A drawing error no longer looks like missing WebGL:** the view showed "needs WebGL" for any error during its first draw, which wiped the map element. The check caught this when the stamp code passed nothing to `addChild` on a map without stamps. The message now appears only when WebGL itself fails.
- **Labels** (slice 3.5, tool L): a click opens a text box on the map and places `label("Text", x=…, y=…)` in the `labels` layer. A drag draws a curve, smoothed and simplified, and the label follows it: `label("Text"):` with a block of points. Labels stay unnamed statements, as in Thettana; the editor addresses them as `label@<line>`. `along=river_1` (already in the format) now makes the text follow that feature's line.
- **Curved text** is placed letter by letter on every frame, in screen space like other labels, so it keeps its size limits (1–1.35×) at any zoom. The text is centred on the curve and read left to right whichever way the curve was drawn. When the curve is shorter than the text at the current zoom, the text is drawn straight at the curve's middle. The SVG export uses `<textPath>`.
- **Regions and borders** (D5): two new feature types. `region` is a named area: a light tint (16 %) and a dashed edge, coloured from a palette by its id unless `color="#rrggbb"` is given, with its name in the area-label style. `border` is a dashed line (national, regional or disputed). Both go into the `political` layer. Regions are painted with the brush (Region, Clear region, world and region maps) and clipped to land; a stroke entirely at sea is refused. Borders are drawn with the Border tool (D), like roads. Generation names new regions but not borders.

## Results (slice 3.1)

From `node tools/bench/m3-check.mjs`: real mouse and keyboard events sent through DevTools to a sandboxed Obsidian, on the intent world. Report: [m3-data/m3-check.json](m3-data/m3-check.json).

| Step | Result |
| --- | --- |
| Click a generated town | Selected; inspector shows *Settlement · town · generated* ([screenshot](m3-data/select.png)) |
| Drag it | File gets `edit generated.settlement.12(at="807.6,1100.6", x=838.3, y=1085.2)`; the cached generation is reused (no regeneration) |
| Rename in the inspector | Same line gets `name="Brightwater"` ([screenshot](m3-data/renamed.png)) |
| Delete key on a generated river | `delete generated.river.1(at=…)` added; the river is gone |
| Drag Harrow (named in the file) | Its own line gets `x=1646.1, y=664.8`; the map regenerates, since the author's settlements shape generation ([screenshot](m3-data/moved-own.png)) |
| Ctrl+Z four times | The file is back byte for byte; Ctrl+Y redoes |
| Problems | None at any step |
| Engine tests | 64 pass, incl. 13 for text edits: each changes only the lines it must, overrides re-attach after regeneration, the cache key ignores generated overrides, hit-testing |

## Results (slice 3.2)

Same check, continued (real mouse and keyboard events in a sandboxed Obsidian).

| Step | Result |
| --- | --- |
| R, then a freehand stroke on Aurelan | `river_1 is river():` with 7 points in the `water` layer; generation named it "the Orgotai" |
| O, kind path, three clicks and Enter | `road_1 is road(kind=path):` with 3 points in a new `roads` layer ([screenshot](m3-data/lines.png)) |
| River with *Flow downhill*, one click on the highest ground | `river_2`: 22 points, smoothed, ending in the sea ([screenshot](m3-data/downhill.png)) |
| Drag the second point of `river_1`, then Alt-click it | The point moves; then 7 points become 6 ([screenshot](m3-data/vertex.png)) |
| Problems | None at any step |
| Engine tests | 67 pass, incl. simplification, flow downhill (never climbs, ends in the sea), new lines and point edits |

Open points:
- **A click lost once:** in one of four runs, the Alt-click that comes right after a point drag was lost. With a half-second pause between the two it worked in three runs out of three. It may be a real race between a click and the save and regeneration that follow an edit; to watch.
- Hand-drawn rivers are thin at overview zoom: their width is in map units, like generated rivers.
- The file is written after Obsidian's usual save delay (about 2 s); the map updates at once.
- Deleting a feature that others refer to (`near=cape_vell`) leaves a broken reference, which the problems list shows. The editor could warn first.
- Nothing stops a settlement being dragged into water; a warning would help.


## Results (slice 3.3)

Same check, continued (real mouse and keyboard events in a sandboxed Obsidian).

| Step | Result |
| --- | --- |
| B, Land, a stroke in open sea | `landmass_1 is landmass():` with 44 points; generation names it and gives it biomes and a town; the 6 generated landmasses stay ([screenshot](m3-data/brush-island.png), [stroke preview](m3-data/brush-stroke.png)) |
| Alt-click inside it (water) | `lake_1 is sea(kind=lake):` |
| Water across a generated coast | `edit generated.landmass.1(at=…):` with the new outline; the cached generation is reused ([screenshot](m3-data/brush-coast.png)) |
| Forest from a generated forest's edge | `edit generated.forest.1(at=…):` with the grown outline ([screenshot](m3-data/brush-forest.png)) |
| Ctrl+Z | Undoes the last stroke only |
| Problems | None at any step. A first run painted a forest past the map's top edge (warning ZYXM028), so strokes are now clipped to the map. |
| Engine tests | 76 pass, incl. 9 for the brush: discs and capsules, joins keep the largest id, cuts split and leave holes, new islands and lakes, a coast grows with only its block of points changed, generated shapes get overrides, clipping to the map, a drawn island keeps the generated world |

Open points:
- Land painted onto a generated landmass is drawn with the land colour, but gets no relief or biome until that ground is generated: overrides change the outline only, after generation. Painting on a landmass named in the file writes its points, which makes it hand-drawn, and the terrain follows.
- Merging two landmasses keeps the larger one's id and drops the other, with its name. Anything that refers to the dropped one (`on=`, `near=`) then shows as a broken reference.

## Results (slice 3.4)

Same check, continued (real mouse and keyboard events in a sandboxed Obsidian).

| Step | Result |
| --- | --- |
| S, mountain, a drag across Aurelan | `stamp_1 is stamp(symbol=mountain, size=…):` with 7 symbols in a new `stamps` layer; no regeneration (generation result from memory) |
| A click beside the row | The same group, now 8 symbols |
| Scatter pines, a drag | `stamp_2` (pine) with 16 symbols, all on land ([screenshot](m3-data/stamps.png)); before the land rule, a stroke on a coast put 49, many in the sea |
| Alt-drag over them | 16 become 15 |
| `stamps/desert/dune.svg` written into the project | Listed under the stamp symbols; a click places `stamp_3 is stamp(set=desert, symbol=dune, size=…)`, drawn from the file ([screenshot](m3-data/stamp-custom.png)) |
| Export as SVG | Mountain, pine and the custom dune are each defined once and placed 24 times with `<use>`; the dune's SVG is embedded |
| Problems | None at any step |
| Engine tests | 83 pass, incl. 7 for stamps: the feature and its errors, grouping, scatter spacing and repeatability, erasing, hit-testing and per-symbol edits, export, and no regeneration or generated name |

Open points:
- Generated mountain ranges still show only as relief and line marks. Drawing generated ranges with mountain symbols at close zoom (Z1) would reuse these symbols.
- Built-in symbols are drawn after custom sprites are loaded but in their own layer, so a custom symbol and a built-in one do not overlap in strict front-to-back order.
- Symbol colours are fixed in the engine; they should come from the map style once styles are chosen (M5).

## Results (slice 3.5)

Same check, continued (real mouse and keyboard events in a sandboxed Obsidian). 26 steps in all, every one as expected, with no problems at any step.

| Step | Result |
| --- | --- |
| L, a click in the inner sea, type "The Shallows", Enter | `label("The Shallows", x=…, y=…)` in the `labels` layer, selected |
| L, a drag over Aurelan, type "Silver Coast", Enter | `label("Silver Coast"):` with its points; 12 letters on screen, turned from −0.38 to +0.43 rad along the arc ([screenshot](m3-data/label-curve.png)) |
| Brush, Region, across Aurelan's coast | `region_1 is region():` in the `political` layer, kept to the land, named "Aberhoswyth" by generation |
| D, a drag | `border_1 is border(kind=national):` in the `political` layer ([screenshot](m3-data/regions.png)) |
| Engine tests | 88 pass, incl. 5 for this slice: letters along a curve (centred, turned, never upside down, too short), labels at a point and on a curve (with renaming), `<textPath>` and `along=` in the export, regions on land only, borders, dashes |

Open points:
- Labels do not avoid each other yet (an open point since M1); a curved label can cross other names.
- A region's tint is faint over strong relief; styles (M5) should decide.
- Region names are placed straight at the region's middle; following the region's long axis would look more like a hand-drawn map.
