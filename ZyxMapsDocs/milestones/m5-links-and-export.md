# M5: Obsidian links and export

Status: done · Dec 8, 2026

Goal (PRD): note links, embeds, journey layer, SVG and PNG export (O2, O3, O4, E1, E2).

Rules from the ADRs:
- Links to notes are normal Obsidian links: `note=[[Chapter 3]]` resolves across the whole vault. The plugin reports these links to Obsidian, so a note's backlinks show the map (ADR 0007).
- Map-to-map links (`parent:`, `submap(map=…)`, `inherited(from=…)`, a settlement's `submap=`) resolve inside the project, and the plugin updates them when maps are moved or renamed inside the project (ADR 0007).
- `.zyxm` is the only source of truth: SVG and PNG are exports, made from the model and never read back. PNG is rendered off screen (ADR 0002, 0003).

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 5.1 | Note links | Link any feature to a note from the inspector, open it with a click or Ctrl-click on the map, preview it on hover; the note's backlinks list the map; links to notes and between maps follow renames and moves (O3, ADR 0007) | Done |
| 5.2 | Export | SVG and PNG of the whole map or the area in view; PNG at a chosen width and pixel density (E1, E2) | Done |
| 5.3 | Embeds | A `zyxmap` code block shows a map, or one area of it, in a note; a click opens the map there; the embed follows changes to the map (O2) | Done |
| 5.4 | Journey layer | Draw a character's route through its stops; the stops are numbered and link to chapter notes; one panel lists a character's journey across every map of the project (O4, Should) | Done |
| 5.5 | Acceptance | Chapter notes of Book 1 linked from Thettana and Zoey Nyxx's city; Zoey's journey across both; a note that embeds both maps; exports of both | Done |

## Decisions made during M5

- **A feature's note in the inspector** (slice 5.1): the linked note (opens to the side; Ctrl-click: in a new tab; hover: Obsidian's preview), an × to unlink it, or "Link a note…": a picker of the vault's notes, newest first, with "Create note …" for a new name (made where Obsidian makes new notes). The link is written as Obsidian would write it from the map (`fileToLinktext`). Generated features get the note in their override. On the map, Ctrl/Cmd-click on a feature with a note opens it in a new tab, and hovering one asks Obsidian for its preview (with Ctrl/Cmd, as for links in notes; the plugin is registered as a hover source).
- **Maps in Obsidian's link index:** Obsidian indexes links in Markdown only. For every map, the plugin puts its note links in `metadataCache.resolvedLinks` and `unresolvedLinks` (so the graph, link counts and "2 backlinks" in the status bar include maps), and puts them back whenever Obsidian resolves links again (it clears them for non-Markdown files).
- **The backlinks pane** needs two Obsidian internals, used defensively (if either is missing, maps are missing from the pane, nothing else): a *link updater* for `.zyxm` (as Canvas registers one), which makes the pane look at maps and lets Obsidian itself rewrite a map's note links when a note is renamed, with its own "Automatically update internal links" setting; and a wrapper around `metadataCache.getCache`, which Obsidian answers with an empty entry for any non-Markdown file: for an indexed map it returns its note links with their positions, for every other file it is Obsidian's own. Both are undone when the plugin unloads. ADR 0007 asks for exactly this result ("the note's backlinks show the map"); there is no public API for it.
- **Map links follow moves** (ADR 0007): when a map is renamed or moved, every map of its project that linked to it (`parent:`, `submap(map=…)`, `inherited(from=…)`, a settlement's `submap=`) gets the new link, written as ADR 0007 asks (the bare name when it is unique, else the path from the project folder). Note links in maps are rewritten by Obsidian through the link updater; without it, the plugin does it, following the same setting.
- **Test maps as fixtures:** the tests and the bench checks now use copies of the test maps as committed (`tests/fixtures/TestMaps/`). The maps in `ZyxMapsDocs/TestMaps/` are the vault's, to be tried and edited freely without breaking the tests; after an intended change to a test map, it is copied to the fixtures too.
- **Three fixes found in maps edited in the vault:** deleting the last feature of a layer left `story is layer(locked=yes):` with nothing under it, an error: the colon now goes with it, and comes back when something is added. Features in a layer with `locked=yes` could be changed on the map: now they are shown and selectable, but every edit, the brush and the stamp eraser leave them alone, and the inspector says why. A brush stroke at close zoom wrote a forest of about 100 points, many repeated and 0.2 units apart: the stroke's own outline is now simplified (6 % of the brush radius) before it is joined with anything, so the coasts it touches keep every point away from it, and repeated points are dropped.
- **Export** (slice 5.2, "Export map as SVG or PNG", or the view's download button): a dialog for the area (the whole map, or the area in view), the format, and for PNG the width in pixels (256–16384) and the pixel density (1×, 2×, 3×: names, symbols and lines drawn that much larger, for print). The file goes next to the map, `thettana.png` or `thettana-area.png`, replacing an earlier export. Drawing a rectangle to export was left out: zooming the view to the area does the same with what is already there.
- **An export looks like the editor at that zoom.** Lines, rivers and roads scale with the map (Z1); names and dots keep their size on screen, and the ranks shown are those the editor shows at that zoom. The SVG export can still show every name, whatever the zoom ("Every name", on for the whole map as before).
- **PNG is drawn off screen by the editor's own renderer** (ADR 0003), in tiles of 1024 × 1024 CSS px that are copied into one image, so an 8192 × 4096 PNG does not hit WebGL's limits. Each tile is read back by rendering the scene into a texture (`extract`), not from the screen buffer. Custom stamps are loaded before the first tile.
- **SVG of an area** (engine `renderSvg(model, { area })`, and `zyxm render --area "x y w h"` on the command line): the viewBox is the area, and only features near it are written (a fifth of the whole map for an area around Zyx).
- **One map service for the plugin:** the map view's caches and generation moved into a service the whole plugin shares, which gives the map as shown (with its generated content) to the views, their neighbours, export, and (next) embeds.
- **Embeds** (slice 5.3): a `zyxmap` code block in a note, with `map:` (a link or a path), and optionally `area:` (x y width height in the map's units), `height:` (pixels; else the area's own shape at the note's width) and `names: all`. A mistake shows as a message saying what to write. The map is drawn by the engine as SVG, with its generated content from the shared map service: no WebGL per embed, and the same look as an export of that area. A click opens the map at that area (Ctrl-click: in a new tab); the embed is drawn again when the map's file changes (300 ms after the last change). Two embeds of one map wait for the same generation.
- **A map link by name follows Obsidian's rules**, as note links do: when two maps in the vault share the name (here the M0 spike's `spike/examples/thettana.zyxm` and the test map), Obsidian picks one, and the embed's caption says which and gives the path to write instead. Inside a project, map links between maps stay project-relative (ADR 0007); an embed lives in a note, which belongs to no project.
- **Journeys** (slice 5.4, O4) use the format's `route`: `journey_1 is route(who="Zoey", stops="aurel, harrow, zyx", part=1):` with its points. The stops are the map's own places by name (settlements, markers, buildings), so a chapter is linked once, on the place (`note=[[Chapter 2]]`), and the route follows it. A stop that is not a place on the map is warning **ZYXM037**, with a suggestion. `part=` (new, optional) orders a character's routes across maps; without it they go from the largest map to the smallest (world, region, city, district). An order by chapter name was tried first and dropped: it put the city before the world as soon as the world's stops linked place notes rather than chapters.
- **The Journey tool** (J): a "Who" box, then clicks on the places the journey passes through, in order; a click away from any place adds a marker `stop_N` there. Enter or a double-click writes the route, and any new markers, into a `journeys` layer as one edit (routes no longer go to `story`, which the test maps lock). A generated village used as a stop is first kept as hand-drawn, so the journey does not depend on a generated id that can change. Routes show at every zoom (rank 1) and get no generated name.
- **Numbered stops**: a white badge with the stop's number, below and to the right of the place's dot (its name is above it), in the editor and in SVG.
- **The Journeys panel** ("Show journeys", right sidebar) follows the project of the map in front: every character, their routes in order with the map's name and level, and the stops numbered through the whole journey with their chapters. A stop opens its map there; a chapter opens the note. It updates when a map of the project changes.
- **The test project gets its notes** (slice 5.5): `TestMaps/Book 1/` (Chapters 1–3 as "Book 1 - Chapter N", and an Atlas of Book 1 that embeds the world, Zoey's way on it, the city and Old Town) and `TestMaps/Places/` (Aurelan, Silverrun, Zyx (city), The Gilded Eel), so every note link in the test maps resolves. Thettana's and the city's links to chapters use those names; Aurel links Chapter 1. Zoey's journey of Book 1 is in both maps: `zoey_leaves` on Thettana (Aurel, Harrow, Zyx, `part=1`) and `zoey_arrives` in the city (the barge's arrival, the Gilded Eel, `part=2`). The additions were made with the engine's own edits (`tools/bench/m5-acceptance.ts`), so they apply to a map as committed and to a copy with other edits alike.
- **A map's move also updates the notes that embed it:** Obsidian does not see links inside code blocks, so the `map:` lines of `zyxmap` blocks that pointed to the old place are rewritten too (a link by name only when the name was unique).
- **An embed with a fixed height shows its area as a map view of that size would:** the area in the middle, with what is around it to fill the frame. Fitting a tall area into a wide frame by scaling the whole drawing first made its names tiny, then (laid out narrow) its lines thick.

## Results (slice 5.1)

From `node tools/bench/m5-check.mjs` (real mouse and keyboard events in a sandboxed Obsidian). Report: [m5-data/m5-check.json](m5-data/m5-check.json).

| Step | Result |
| --- | --- |
| Notes for the links in the test maps (Places/Aurelan, Book 1/Chapter 3, …) | Aurelan's backlinks: Thettana (and the M0 spike's example map, which links to it too); the Gilded Eel's: the city; Chapter 3's: Thettana. The backlinks pane lists the maps ([screenshot](m5-data/backlinks.png)) |
| Click Harrow, "Link a note…", type "Harrow", Enter | A note Harrow is made and `note=[[Harrow]]` written on Harrow's line ([screenshot](m5-data/note-linked.png)) |
| Ctrl-click on Zyx | Its note opens in a new tab (one tab) |
| Rename Places/Aurelan → Places/Aurelan of the North | Thettana's link becomes `note=[[Aurelan of the North]]`; the backlinks follow |
| Move cities/zyx → cities/zyx-city | Thettana's `submap(map=[[zyx-city]])` and the settlement's `submap=`, and Old Town's `parent:` and `inherited(from=…)`, all follow; no problems |
| Engine tests | 111 pass, incl. links found by kind and rewritten with their headings and aliases, linking and unlinking a note (own and generated features), and the three fixes |

## Results (slice 5.2)

Same check, continued.

| Step | Result |
| --- | --- |
| PNG of the whole of Thettana, 1600 px | 1600 × 800, 372 KB, 2.5 s ([the image](m5-data/export-thettana.png)) |
| PNG of the whole of Thettana, 8192 px at 2× | 8192 × 4096 (32 tiles), 3.8 MB, 5.3 s |
| PNG of the area in view, Zyx to Harrow, 2000 px at 2× | 2000 × 1418 ([the image](m5-data/export-area.png)) |
| SVG of the same area | viewBox `980.3 560 479.39 340`, 238 KB, with the names the editor shows there (Zyx, Harrow, King's Road, Mirror Lake, the generated rivers …) |
| The dialog, from the command, with its defaults ([screenshot](m5-data/export-dialog.png)) | 4096 × 2048 PNG next to the map |
| Engine tests | 112 pass, incl. an area export (viewBox, only what is near it, the ranks shown at that zoom); the whole-map SVG snapshots are unchanged |

## Results (slice 5.3)

Same check, continued: a note "Book 1/Atlas" in reading view.

| Step | Result |
| --- | --- |
| Five `zyxmap` blocks: the world (height 300), the area around Zyx on it, the world by name only, the city, and a map that does not exist | The world, the area (viewBox `1150 560 140 100`, 700 × 500) and the city drawn; the one by name shows the spike's Thettana and says so ("2 maps are called thettana; this is spike/examples/thettana.zyxm. Write its path to choose …"); the last says "no map `nowhere` in this vault" ([screenshot](m5-data/embeds.png)) |
| A label "Gulf of Zoey" added to Thettana's file, outside Obsidian | Both Thettana embeds are drawn again with it |
| A click on the area embed | Thettana opens with exactly that area in view (1150–1290 × 560–660) ([screenshot](m5-data/embed-opened.png)) |
| Engine tests | 113 pass, incl. reading the code block (settings, and a message for each mistake) |

Open point: in an embed of a small area of a world (here about 29 times the world's fit), the world's rivers and roads are wide, since lines scale with the map (Z1, as in an SVG). Names and dots keep their size.

## Results (slice 5.4)

Same check, continued.

| Step | Result |
| --- | --- |
| Thettana, J, Who "Zoey", clicks on Aurel, Harrow, Zyx and the sea, Enter | `stop_1 is marker(icon=pin, …)` and `journey_1 is route(who="Zoey", stops="aurel, harrow, zyx, stop_1"):` in a new `journeys` layer; the stops numbered 1–4 ([screenshot](m5-data/journey-world.png)); no problems |
| The city, J, clicks on the barge's arrival and the Gilded Eel, Enter | `journey_1 is route(who="Zoey", stops="arrival, inn"):` |
| "Show journeys" | Zoey: Thettana · world (Aurel, Harrow · Harrow, Zyx · Zyx (city), stop_1), then Zyx · city (arrival · Book 1 - Chapter 2, The Gilded Eel · The Gilded Eel), numbered 1–6 ([screenshot](m5-data/journeys-panel.png)) |
| A click on Harrow in the panel | Thettana opens with Harrow in view |
| Engine tests | 117 pass, incl. a route written and valid with its stops and notes, the stop warning, the order across maps (part= first), and the numbered stops in SVG |

## Results (slice 5.5: acceptance)

Same check, continued (21 steps in all, every one as expected; report [m5-data/m5-check.json](m5-data/m5-check.json)).

| Step | Result |
| --- | --- |
| The test maps' note links | All resolve: Thettana links Aurelan, Silverrun, Zyx (city), Book 1 - Chapter 1 and Chapter 3; Chapter 1's backlinks list Thettana; Aurelan's list Thettana and Chapter 1 |
| Atlas of Book 1 (`TestMaps/Book 1/Atlas.md`) in reading view | Four maps: the world with Zoey's numbered stops, her way from Aurel to Zyx (stops 1–4 on the world map, with a journey drawn by the check), the city, and Old Town ([screenshot](m5-data/atlas.png)) |
| The Journeys panel | Zoey: Thettana (Aurel · Book 1 - Chapter 1, Harrow, Zyx · Zyx (city)), then the city (arrival · Book 1 - Chapter 2, The Gilded Eel), numbered through, followed by the journeys the check drew |
| Exports | Thettana as PNG at 1600 px ([image](m5-data/export-thettana.png)) and 8192 px at 2×, an area of it as PNG ([image](m5-data/export-area.png)) and SVG, the city as PNG at 1600 px ([image](m5-data/export-zyx.png)) |
| The city moved to zyx-city | The atlas's `map:` line follows, besides Thettana's and Old Town's links |
| Engine tests | 119 pass |

Open points:
- Lines (rivers, roads, routes) scale with the map, as PRD Z1 asks of an SVG; in an embed or export of a small area of a world, the world's rivers and roads are wide. Names and dots keep their size.
- The backlinks pane shows a map's links without the text around them (the pane renders Markdown context; a map is not Markdown).
- A note that embeds a map is not a link to it in Obsidian's index (a code block is not a link), so the map's backlinks do not list the note.
- The plugin uses three Obsidian internals for maps in the backlinks pane (the link updaters, the metadata cache's `getCache`, and the link index's maps of resolved and unresolved links); each is used defensively, but an Obsidian update could change them.

## M5 summary

O2, O3, O4, E1 and E2 are in: any feature links to a note (picked or created from the inspector; Ctrl-click and hover preview on the map), and notes' backlinks list the maps; note and map links follow renames and moves (ADR 0007); a map or an area of it exports to SVG or PNG (up to 16384 px, in tiles), looking as the editor does at that zoom; maps show in notes through `zyxmap` blocks, which open the map there and follow its changes; a character's journey runs through places across the maps of a project, numbered, with chapter notes, in a Journeys panel. The test project carries Book 1's notes, Zoey's journey and an atlas. Along the way, three fixes from maps edited in the vault: empty layers left by a delete, locked layers that could be edited, and brush strokes with far too many points.
