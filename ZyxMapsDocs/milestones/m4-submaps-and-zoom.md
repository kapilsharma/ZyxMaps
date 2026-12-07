# M4: Sub-maps and zoom

Status: in progress · started Dec 7, 2026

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
| 4.2 | Drill-down zoom | Zooming into a child's area loads it in the background, cross-fades it in over the parent and makes it the active map; zooming out of a child goes back to the parent the same way (Z1, Z3) | |
| 4.3 | Finding sub-maps | Breadcrumb of the path from the world down (Z4); Ctrl outlines every child area, a click opens it (Z5, Z3); go up one level | |
| 4.4 | Keeping in step | The parent hash shows when a child's inherited outlines are out of date; a command refreshes them without touching the child's own content. Generation on a region map keeps its inherited coast and rivers | |
| 4.5 | Acceptance | Zoey Nyxx's city made from Thettana with the tools, a district map under it, drill-down from the world to the district measured: outline offset at the switch and frame times | |

## Decisions made during M4

- **What a child inherits** (slice 4.1): the parent's landmasses, lakes and seas with outlines, rivers, and mountain ranges, as shown on the parent, so generated rivers and their generated names are included. ADR 0001 says "coastline, rivers and elevation edges"; mountain ranges are the elevation edges the format has. Areas are clipped with polygon-clipping, so a landmass cut in two becomes two pieces (`aurelan`, `aurelan_2`), not one ring with seams. Lines are clipped with the Liang–Barsky code from the M0 spike. Generated ids become plain ones (`generated.river.3` → `river_3`). Roads and settlements are not inherited: the child maps them in its own detail.
- **Scale:** the child's longer side becomes about 2560 units, at a round factor (1, 2, 2.5, 4, 5, 8, 10, 16, 20, 25, 32, 40, 50, 64, 80, 100 …). The 64 × 40 area of Zyx becomes 2560 × 1600 at ×40, as in the hand-made M1 file. The `scale:` line is derived from the parent's (`1 unit = 10 km` → `1 unit = 250 m`).
- **Level:** one step down. A world's child is a region when the area is wider than 5 % of the world, else a city; a region's child is a city; a city's child is a district. The dialog can change it.
- **Where the file goes:** `regions/`, `cities/` or `districts/` in the project folder, named from the map's name (`Zoey's Harbour` → `zoeys-harbour.zyxm`, with `-2` and so on if taken). Links both ways are written as ADR 0007 asks: the bare name when it is unique in the project, else the path from the project folder.
- **The parent's `submap(...)` line** is one undoable edit, kept next to the other submap lines. Undo removes the line but not the new file: deleting files is left to the author.
- **`parent-hash`** is a hash of the inherited statements, so it changes only when the parent changes inside the area (tested: moving a label elsewhere leaves it, moving a coast point inside changes it). Slice 4.4 uses it.

## Results (slice 4.1)

From `node tools/bench/m4-check.mjs` (real mouse and keyboard events in a sandboxed Obsidian). Report: [m4-data/m4-check.json](m4-data/m4-check.json).

| Step | Result |
| --- | --- |
| Thettana, M, a drag around Harrow, "Harrow", Enter | The dialog asks for the name and level ([screenshot](m4-data/submap-dialog.png)); `cities/harrow.zyxm` is made (2560 × 1600, ×64, `1 unit = 156.3 m`) and `submap(map=[[harrow]], area="1196 845 40 25", level=city)` is added to Thettana |
| Ctrl+Z, Ctrl+Y | The submap line goes and comes back |
| Open the new city | Aurelan's coast, inherited and read-only; no problems ([screenshot](m4-data/submap-child.png)) |
| Engine tests | 99 pass, incl. 5 for sub-maps: scale, level and units; a child at Zyx with the coast and the Silverrun in the right place (points inside Aurelan on the parent are inside on the child); the hash; open sea; generated rivers with their names; the submap line |
