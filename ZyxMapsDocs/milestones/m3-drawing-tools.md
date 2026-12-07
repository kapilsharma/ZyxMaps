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
| 3.2 | Lines | Draw rivers (taper; optional snap to flow downhill) and roads, paths and sea routes by type (D2, D4); freehand strokes simplified; edit the points of a line | |
| 3.3 | Land and water brush | Paint land and water (D1): the brush works on a raster, traced back into vector coastlines and merged with the landmass under it; the same brush for forests and districts | |
| 3.4 | Stamps and scatter | Mountains, hills and forests as stamps and scatter brushes (D3); custom stamp sets, possibly drawn in Zyxd (D8) | |
| 3.5 | Labels and regions | Place labels, including along a curve (D6); borders and named regions (D5, Should) | |
| 3.6 | Acceptance | Hand edits survive regeneration on Thettana: edit, change the seed or intent, regenerate, check every edit (the experiment ADR 0006 asks for) | |

## Decisions made during M3

- **The cache key ignores overrides of generated features** (`edit generated.…` and `delete generated.…`), blank lines and the section header, since these change only what is shown after generation. Renaming, moving or deleting a generated feature therefore reuses the cached result instead of generating again. Overrides of the author's own features stay in the key, because they are applied before generation.
- **Map gestures:** a click selects (or clears) and dragging empty map pans. Dragging the selected feature moves it, committed as one edit on release; until then it is only previewed. Delete or Backspace deletes, Escape clears the selection, Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes. The map must have keyboard focus (clicking it gives it focus).
- **Where an edit goes** (ADR 0006): the author's own features change in place (`x=`, `y=`, `name=`, `rank=`, their block of points, or the whole statement on delete). Generated features get `edit generated.<type>.<n>(at="x,y", …)` or `delete generated.<type>.<n>(at="x,y")`, where `at=` is where the feature was when it was edited, so the override finds it again after regeneration. Features inherited from a parent map refuse edits with a message.
- **Moving a feature that generation placed for a name** (a settlement with hints, or a landmass asked for by shape) writes its coordinates into the file, which makes it hand-placed from then on. Its hints stay in the file.
- **Undo history** is per view and per file, up to 200 edits, and is cleared when another file opens in the view. Typing in source mode keeps CodeMirror's own history.
- **Shared points are never changed:** overrides are applied to copies, never to the cached generation result. A test caught overrides moving the cached settlement itself, which would have moved it again on every redraw.
- **Validator:** `edit` and `delete` may name `generated.<type>.<n>` without the feature being listed in the file. Only the type is checked.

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

Open points:
- The file is written after Obsidian's usual save delay (about 2 s); the map updates at once.
- Deleting a feature that others refer to (`near=cape_vell`) leaves a broken reference, which the problems list shows. The editor could warn first.
- Nothing stops a settlement being dragged into water; a warning would help.

