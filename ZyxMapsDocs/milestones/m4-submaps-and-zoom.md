# M4: Sub-maps and zoom

Status: done · Dec 7, 2026

Goal (PRD): create Zoey Nyxx's city as a sub-map of Thettana, with smooth zoom and drill-down (Z1–Z5).

Rules from the ADRs:
- Each level is its own `.zyxm` file. A child is pinned to a rectangle of its parent (`parent` and `area` in its frontmatter), and the parent lists it with a `submap(...)` line (ADR 0001). Links resolve inside the project (ADR 0007).
- The child inherits the parent's full-detail coastline, rivers and elevation edges, clipped to the area and scaled to the child's units, in a read-only `inherited(...)` section with a hash of the parent's content there (ADR 0001, 0002).
- Parent and child are joined by a cross-fade: it starts when the child's area covers 60 % of the view and ends at 100 %, with hysteresis on the way out. The child is loaded in the background from about 30 %. The switch happens inside the parent's full-detail band (ADR 0001).
- Ctrl (Cmd on macOS) outlines every child area; a click on one opens it (ADR 0001, Z5, Z3).

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 4.1 | Create a sub-map | A sub-map tool: drag a rectangle on a map, name the new map and pick its level; the engine clips the parent's land, lakes, rivers and mountain ranges to it and scales them, writes the child file in the project, and adds a `submap(...)` line to the parent (Z2) | Done |
| 4.2 | Drill-down zoom | Zooming into a child's area loads it in the background, cross-fades it in over the parent and makes it the active map; zooming out of a child goes back to the parent the same way (Z1, Z3) | Done |
| 4.3 | Finding sub-maps | Breadcrumb of the path from the world down (Z4); Ctrl outlines every child area, a click opens it (Z5, Z3); go up one level | Done |
| 4.4 | Keeping in step | The parent hash shows when a child's inherited outlines are out of date; a command refreshes them without touching the child's own content. Generation on a region map keeps its inherited coast and rivers | Done |
| 4.5 | Acceptance | Zoey Nyxx's city made from Thettana with the tools, a district map under it, drill-down from the world to the district measured: outline offset at the switch and frame times | Done |

## Decisions made during M4

- **What a child inherits** (slice 4.1): the parent's landmasses, lakes and seas with outlines, rivers, and mountain ranges, as shown on the parent, so generated rivers and their generated names are included. ADR 0001 says "coastline, rivers and elevation edges"; mountain ranges are the elevation edges the format has. Areas are clipped with polygon-clipping, so a landmass cut in two becomes two pieces (`aurelan`, `aurelan_2`), not one ring with seams. Lines are clipped with the Liang–Barsky code from the M0 spike. Generated ids become plain ones (`generated.river.3` → `river_3`). Roads and settlements are not inherited: the child maps them in its own detail.
- **Scale:** the child's longer side becomes about 2560 units, at a round factor (1, 2, 2.5, 4, 5, 8, 10, 16, 20, 25, 32, 40, 50, 64, 80, 100 …). The 64 × 40 area of Zyx becomes 2560 × 1600 at ×40, as in the hand-made M1 file. The `scale:` line is derived from the parent's (`1 unit = 10 km` → `1 unit = 250 m`).
- **Level:** one step down. A world's child is a region when the area is wider than 5 % of the world, else a city; a region's child is a city; a city's child is a district. The dialog can change it.
- **Where the file goes:** `regions/`, `cities/` or `districts/` in the project folder, named from the map's name (`Zoey's Harbour` → `zoeys-harbour.zyxm`, with `-2` and so on if taken). Links both ways are written as ADR 0007 asks: the bare name when it is unique in the project, else the path from the project folder.
- **The parent's `submap(...)` line** is one undoable edit, kept next to the other submap lines. Undo removes the line but not the new file: deleting files is left to the author.
- **`parent-hash`** is a hash of the inherited statements, so it changes only when the parent changes inside the area (tested: moving a label elsewhere leaves it, moving a coast point inside changes it). Slice 4.4 uses it.
- **Drill-down** (slice 4.2): the view keeps one neighbour map drawn with the active one, on a second canvas in the same view: the child being zoomed into, or the parent behind an open child. Canvases are transparent outside their own map (the sea colour behind them is the view's background), and the deeper level's canvas is always on top, so the parent shows around a child. The neighbour's camera is derived from the active one (child scale = parent scale ÷ k, origin = (parent origin − area) × k), so outlines line up by construction.
- **How full the child is** is measured against its own fit, not the whole view: a child whose shape differs from the view's never covers all of it at fit. The thresholds of ADR 0001 apply to that measure: the child loads at 30 %, fades in from 60 % to 100 % (smoothstep), the parent is muted to 65 % as it does, and the view switches to the child at 100 %, which is exactly where the child just fits. Zooming out of a child switches back below 90 %. A child opened directly is therefore opaque at fit, with the muted parent around it.
- **A switch keeps what is on screen:** the view opens the other file in the same leaf (so Obsidian's Back goes up a level), and hands over both renderers and the camera: the child's renderer becomes the main one, the parent's the neighbour. Nothing is built again, and a world's generated content is not even merged again (same text, same cached result). Zoom limits travel with the camera.
- **One neighbour at a time:** zooming into a district while a city is open replaces the city's parent with the district. Wheel zoom keeps going through a switch: its anchor is a screen point, which both cameras share.
- **Opening and going up are camera moves** (slice 4.3): a click on a sub-map's outline flies the camera onto its area (650 ms, scale eased on a log scale), and the drill-down switches to the sub-map as it arrives; "Go up" zooms out around the centre (700 ms, ×0.1) and the drill-down switches to the parent on the way. So every way between levels looks the same as zooming by hand. The zoom-out works in screen terms, so it carries on through the switch.
- **Ctrl or Cmd outlines every sub-map** of the active map, with its name (read from the sub-map's frontmatter; "(missing)" when its file is not in the project). The outlines are DOM elements over the map, so they take hover and clicks directly; the editor ignores presses on them.
- **The breadcrumb** (top centre, only on maps with a parent) follows `parent:` links up to the world, at most 8 steps, stopping at a loop or a missing map. The parent's entry zooms out; one further up opens that map directly.
- **Command "Go up to the parent map"**, available when the active map has a parent.
- **Fonts are named per renderer.** Pixi's bitmap fonts are global: when the neighbour's renderer was destroyed it uninstalled the fonts the active map was still using, and every label turned white. Each renderer now installs its own.
- **Out of date** (slice 4.4, ADR 0001): when a child opens, and whenever its parent's file changes, the view works out what the child would inherit now and compares its hash with the child's `parent-hash`. A mismatch is warning **ZYXM036** in the problems list, with a Refresh button (a child with no `parent-hash`, like the M1 Zyx file, counts as out of date). The parent is read as saved and generated, from the caches.
- **Refresh** ("Refresh outlines inherited from the parent map", or the button) rewrites only the `inherited(...)` section and its `parent-hash`, as one undoable edit. The child's own layers, overrides and comments are untouched; refreshing again changes nothing. An outline the parent no longer has disappears from the child, and anything of the child's that referred to it shows as a broken reference.
- **A child map has the land its parent gives it:** generation never adds a template of its own on a map with a parent (generator 0.2.2). Its inherited land, lakes, rivers and ranges are fixed inputs, as hand-drawn ones are; rivers, biomes, settlements, roads and names are generated inside them.
- **A new sub-map is made from the parent as saved and generated.** The view's model can still show the previous generation while a new one runs; taking the outlines from it made a new region out of date at once.
- **Repeated points are dropped** from inherited outlines (clipping can leave a point twice), so the hash depends on the outline alone.
- **Under a city, a child also inherits its main outlines** (slice 4.5, PRD Z2: "inherits the outer map's main outlines"): districts, walls, streets and buildings, besides land, water, rivers and ranges. Old Town gets the city's coast, the Silverrun and Old Town's own outline.
- **Rounding:** clipping can put a point that falls on a rounding boundary (x.x5) either side of it from one run to the next, so two hashes of the same outlines can differ. When the hash does not match, the outlines are compared with a tolerance (same statements, points within 0.2 child units) before the child is called out of date, and a refresh that would change nothing beyond that is not written.
- **A pool of renderers:** the view keeps the parent and the child of the active map in two slots, and the renderers of maps not needed right now in a pool of up to three (least recently used dropped first), each with its own WebGL canvas. Going back up from a district to the world reuses the world's renderer instead of building its geometry again (that was a 216 ms frame), and a world's renderer is no longer destroyed on the way down (150 ms). A neighbour is drawn once while still hidden, so its first visible frame does not build its labels.

## Results (slice 4.1)

From `node tools/bench/m4-check.mjs` (real mouse and keyboard events in a sandboxed Obsidian). Report: [m4-data/m4-check.json](m4-data/m4-check.json).

| Step | Result |
| --- | --- |
| Thettana, M, a drag around Harrow, "Harrow", Enter | The dialog asks for the name and level ([screenshot](m4-data/submap-dialog.png)); `cities/harrow.zyxm` is made (2560 × 1600, ×64, `1 unit = 156.3 m`) and `submap(map=[[harrow]], area="1196 845 40 25", level=city)` is added to Thettana |
| Ctrl+Z, Ctrl+Y | The submap line goes and comes back |
| Open the new city | Aurelan's coast, inherited and read-only; no problems ([screenshot](m4-data/submap-child.png)) |
| Engine tests | 99 pass, incl. 5 for sub-maps: scale, level and units; a child at Zyx with the coast and the Silverrun in the right place (points inside Aurelan on the parent are inside on the child); the hash; open sea; generated rivers with their names; the submap line |

## Results (slice 4.2)

Same check, continued: real mouse-wheel events at the mouth of the Silverrun on Thettana, 40 notches in and 40 out, with every animation frame recorded in the page ([m4-data/drill-frames.json](m4-data/drill-frames.json)).

| Step | Result |
| --- | --- |
| Wheel in | `cities/zyx.zyxm` loads in the background (57–116 ms, of which 26–38 ms building it on the GPU), fades in over 22–23 frames and becomes the active map in the same view and leaf; Thettana is now its neighbour |
| Wheel out | Back to Thettana below 90 %; the city stays drawn until it fades out |
| Half-way (the city filling 80 % of what it can) | The city at opacity 0.5, Thettana at 0.825 around and under it; the coast and the Silverrun line up ([screenshot](m4-data/drill-fade.png)) |
| Frames, whole path (509–590 frames) | median 17.7–17.8 ms, p95 18.3–18.4 ms, p99 19 ms; the 7 frames around each switch 17–18 ms |
| Frames over 33 ms | 2–3 per run: the first draw of the child just after it loads (35 ms), the first draw of the parent when it shows again on the way out (45 ms), and once 90 ms when the check jumped the camera straight from the world's fit to deep zoom |
| Problems | None |
| Engine tests | 102 pass, incl. 3 for cameras, coverage and fade (a point is at the same place on screen on both maps) |

Open points:
- The first draw of a map at a new zoom costs one dropped frame (labels are built on first draw). Drawing the neighbour once while it is still hidden would move that cost earlier.
- Roads, rivers and forest edges scale with the map (Z1: "as when zooming an SVG"). At the switch, about 60 times the world's fit, Thettana's roads are much wider than the city's streets. A width that grows more slowly with zoom would make the cross-fade calmer; to look at in 4.5.
- The neighbour is loaded and built on the main thread (26–38 ms for a city); a world as neighbour takes longer (its geometry, about 0.3 s), but only when a child is opened directly, not after a drill-down.

## Results (slice 4.3)

Same check, continued.

| Step | Result |
| --- | --- |
| Ctrl held on Thettana | Zyx and Harrow outlined with their names ([screenshot](m4-data/ctrl-outlines.png)) |
| Ctrl-click on Zyx's outline | The camera flies in and the city opens; the breadcrumb reads "Thettana › Zyx" ([screenshot](m4-data/breadcrumb.png)) |
| Click "Thettana" in the breadcrumb | Zooms out to Thettana; the breadcrumb hides (the world has no parent) |
| "Go up to the parent map" on the city opened directly | Thettana opens the same way |

## Results (slice 4.4)

Same check, continued.

| Step | Result |
| --- | --- |
| Open Zyx (made by hand in M1, no `parent-hash`) | ZYXM036: the outlines inherited from Thettana are out of date |
| Refresh in the problems list | The inherited section gets Thettana's outlines and a `parent-hash`; Old Town, the Docks, the wall, the inn, the story layer and the override are unchanged; no problems |
| Move a point of Thettana's coast inside Zyx's area, on disk | The open city reports ZYXM036 at once |
| Command "Refresh outlines inherited from the parent map" | In step again |
| Sub-map tool on north Aurelan (the dialog proposes Region) | `regions/north-aurelan.zyxm`, generated inside its inherited coast: no land of its own, 62 rivers, 42 settlements, Mirror Lake and the Spine from Thettana; no problems ([screenshot](m4-data/region.png)) |
| Engine tests | 104 pass, incl. refreshing Zyx (only the section changes; then in step; a second refresh changes nothing; a parent change inside the area puts it out of step) and a region with no generated land |

## Results (slice 4.5: acceptance)

**The test maps** ([tools/bench/m4-acceptance.ts](../../tools/bench/m4-acceptance.ts)): Zoey Nyxx's city, hand-made in M1, was out of step with Thettana (no `parent-hash`); it is refreshed with the same code as the editor's Refresh. Its coast moved by at most 1.5 city units (0.04 Thettana units) from the M1 copy; the inherited ids are now Thettana's own (`aurelan`, `silverrun`). A district map, `districts/old-town.zyxm` (×4, `1 unit = 62.5 m`), is made under the city as the Sub-map tool makes it, and the city lists it.

**Outlines at the switch** ([m4-data/align.json](m4-data/align.json)): every inherited vertex, taken back to the parent's units, lies on the parent's own outline: 0 px off at the zoom where the view switches (Thettana → Zyx: 23 px per Thettana unit; Zyx → Old Town: 1.5 px per city unit). The parent's coordinates have one decimal and the scales are whole numbers, so nothing is lost in rounding; points where the area cuts an outline are not counted, as they are not on the parent's outline. The cameras are derived exactly (tested: a point is at the same place on screen on both maps), so what lines up in the file lines up on screen.

**In Obsidian** (`node tools/bench/m4-check.mjs`, 20 steps, all as expected):

| Path | Result |
| --- | --- |
| Thettana → Zyx → Old Town and back, 75 wheel notches in and 75 out, nothing else | Four switches: thettana → zyx → old-town → zyx → thettana; the breadcrumb reads "Thettana › Zyx › Old Town" at the bottom ([screenshot](m4-data/district.png)) |
| Frames over the whole path (1760 frames) | median 16.7 ms, p95 17.2 ms, p99 18.3 ms; the 5 frames around each of the four switches 15.9–17.1 ms |
| Frames over 33 ms | 4 frames, 50–67 ms, each once: when a neighbour is loaded and built (the city as Thettana fills with it, the district as the city does) and the first frame back on the world. Before the renderer pool, the worst was 367 ms |
| Thettana → Zyx and back only | median 16.7 ms, p95 17.2 ms, max 33.5 ms (one frame) |
| M3 check, run again on the new renderer | 33 steps, every one as expected |
| Engine tests | 105 pass |

Open points:
- ADR 0001 (decision 5) wants a child's geometry built off the main thread. Generation runs in the worker, but parsing and building the GPU geometry of a neighbour run on the main thread: 23–38 ms for a city, which shows as one 50–67 ms frame when a neighbour loads. Building the geometry in a worker (Pixi's geometry, or our own vertex buffers) would remove it.
- Roads, rivers and forest edges grow with zoom, as in an SVG (Z1). At a switch, about 40–60 times a world's fit, a world's roads are much wider than the city's streets under them during the fade.
- The view holds up to four WebGL canvases (the active map and three in the pool). Fine on a desktop; the pool size could follow available memory.
- A sub-map's file is never deleted by the editor (undo removes the `submap(...)` line only).

## M4 summary

Z1–Z5 are in: a sub-map tool that makes a child from an area of its parent with its inherited outlines (Z2); drill-down by zooming, with a cross-fade and the switch handing the renderers over, both ways (Z1, Z3); Ctrl outlines with click-to-open, a breadcrumb and going up (Z5, Z3, Z4); children that report when their parent has changed and refresh in one edit; region maps that generate inside the land their parent gives them. Zoey Nyxx's city is in step with Thettana, with a district map under it, and the whole path from the world to the district is drawn at a median 16.7 ms a frame.
