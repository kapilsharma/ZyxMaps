# M5: Obsidian links and export

Status: in progress · started Dec 8, 2026

Goal (PRD): note links, embeds, journey layer, SVG and PNG export (O2, O3, O4, E1, E2).

Rules from the ADRs:
- Links to notes are normal Obsidian links: `note=[[Chapter 3]]` resolves across the whole vault. The plugin reports these links to Obsidian, so a note's backlinks show the map (ADR 0007).
- Map-to-map links (`parent:`, `submap(map=…)`, `inherited(from=…)`, a settlement's `submap=`) resolve inside the project, and the plugin updates them when maps are moved or renamed inside the project (ADR 0007).
- `.zyxm` is the only source of truth: SVG and PNG are exports, made from the model and never read back. PNG is rendered off screen (ADR 0002, 0003).

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 5.1 | Note links | Link any feature to a note from the inspector, open it with a click or Ctrl-click on the map, preview it on hover; the note's backlinks list the map; links to notes and between maps follow renames and moves (O3, ADR 0007) | Done |
| 5.2 | Export | SVG and PNG of the whole map, the area in view, or a rectangle; PNG at a chosen width (E1, E2) | |
| 5.3 | Embeds | A `zyxmap` code block shows a map, or one area of it, in a note; a click opens the map there; the embed follows changes to the map (O2) | |
| 5.4 | Journey layer | Draw a character's route through its stops; the stops are numbered and link to chapter notes; one panel lists a character's journey across every map of the project (O4, Should) | |
| 5.5 | Acceptance | Chapter notes of Book 1 linked from Thettana and Zoey Nyxx's city; Zoey's journey across both; a note that embeds both maps; exports of both | |

## Decisions made during M5

- **A feature's note in the inspector** (slice 5.1): the linked note (opens to the side; Ctrl-click: in a new tab; hover: Obsidian's preview), an × to unlink it, or "Link a note…": a picker of the vault's notes, newest first, with "Create note …" for a new name (made where Obsidian makes new notes). The link is written as Obsidian would write it from the map (`fileToLinktext`). Generated features get the note in their override. On the map, Ctrl/Cmd-click on a feature with a note opens it in a new tab, and hovering one asks Obsidian for its preview (with Ctrl/Cmd, as for links in notes; the plugin is registered as a hover source).
- **Maps in Obsidian's link index:** Obsidian indexes links in Markdown only. For every map, the plugin puts its note links in `metadataCache.resolvedLinks` and `unresolvedLinks` (so the graph, link counts and "2 backlinks" in the status bar include maps), and puts them back whenever Obsidian resolves links again (it clears them for non-Markdown files).
- **The backlinks pane** needs two Obsidian internals, used defensively (if either is missing, maps are missing from the pane, nothing else): a *link updater* for `.zyxm` (as Canvas registers one), which makes the pane look at maps and lets Obsidian itself rewrite a map's note links when a note is renamed, with its own "Automatically update internal links" setting; and a wrapper around `metadataCache.getCache`, which Obsidian answers with an empty entry for any non-Markdown file: for an indexed map it returns its note links with their positions, for every other file it is Obsidian's own. Both are undone when the plugin unloads. ADR 0007 asks for exactly this result ("the note's backlinks show the map"); there is no public API for it.
- **Map links follow moves** (ADR 0007): when a map is renamed or moved, every map of its project that linked to it (`parent:`, `submap(map=…)`, `inherited(from=…)`, a settlement's `submap=`) gets the new link, written as ADR 0007 asks (the bare name when it is unique, else the path from the project folder). Note links in maps are rewritten by Obsidian through the link updater; without it, the plugin does it, following the same setting.
- **Test maps as fixtures:** the tests and the bench checks now use copies of the test maps as committed (`tests/fixtures/TestMaps/`). The maps in `ZyxMapsDocs/TestMaps/` are the vault's, to be tried and edited freely without breaking the tests; after an intended change to a test map, it is copied to the fixtures too.
- **Three fixes found in maps edited in the vault:** deleting the last feature of a layer left `story is layer(locked=yes):` with nothing under it, an error: the colon now goes with it, and comes back when something is added. Features in a layer with `locked=yes` could be changed on the map: now they are shown and selectable, but every edit, the brush and the stamp eraser leave them alone, and the inspector says why. A brush stroke at close zoom wrote a forest of about 100 points, many repeated and 0.2 units apart: the stroke's own outline is now simplified (6 % of the brush radius) before it is joined with anything, so the coasts it touches keep every point away from it, and repeated points are dropped.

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
