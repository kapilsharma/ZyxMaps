# Zyx Maps — Product Requirements (v0.1 draft)

Dec 7, 2026 · Kapil Sharma · updated Dec 8, 2026 for [ADR 0009](adr/0009-azgaar-based-world-generation.md) (generate, then lock and edit)

Zyx Maps is an open-source Obsidian plugin for desktop that generates and hand-draws fantasy maps, from a whole planet down to a single neighbourhood, stored as text files in the vault.

## Overview and problem

Fiction writers and worldbuilders need maps that grow with their story: a world first, then the city where a chapter happens, then the street where a scene plays out. Today that takes several tools that don't talk to each other.

- **Generators** such as Azgaar's Fantasy Map Generator make convincing worlds, but drawing on them by hand is limited and they stop at world or region scale.
- **Drawing tools** such as Inkarnate give rich brushes and stamps, but generate nothing, are closed source, and save images rather than data.
- **Obsidian map plugins** such as Leaflet display an existing image with markers. None generate or draw a map.

Zyx Maps closes that gap: generate starting maps until one fits, lock it, refine it by hand, zoom into linked sub-maps for cities and districts, and link every place to notes in the vault. Map files are plain text, so an AI agent can read and write them from instructions.

## Goals and non-goals

The first release succeeds if both test maps (Thettana and Zoey Nyxx's city) can be generated, refined by hand and navigated by zoom inside Obsidian.

**Goals**

1. Generate a believable map from a seed and a few generation options, as many times as wanted, then lock it and edit it by hand.
2. Edit any map by hand with Inkarnate-style tools: land, water, rivers, mountains, forests, roads, labels.
3. Zoom from world level to city and district level through linked sub-maps.
4. Store maps as human-readable `.zyxm` text that works with Git and that AI agents can write.
5. Link places on a map to notes in the vault, both ways.
6. Export to SVG and PNG.
7. Link maps: select an area of a map to create a linked zoom-in map that takes its main outlines from the outer map, then fill in that area's detail. On the outer map, holding a shortcut key (such as Ctrl) outlines every linked inner map that can be zoomed into.

**Non-goals (v1)**

- Mobile Obsidian, a standalone desktop app, or a web version
- Real-world GIS data or accurate Earth projections
- Multi-user live editing
- Hosted services: everything runs locally, with no server cost
- Battle maps and dungeon grids (TTRPG maps are in scope from world down to city and district level)
- A separate core library repo (extract later if needed)

## Users and use cases

The primary user is a novelist who plans and writes in Obsidian; tabletop RPG (TTRPG) game masters are the second main user, and worldbuilders a secondary one.

| Use case | Who | What they do |
| --- | --- | --- |
| Start a world | Novelist | Generate planets from generation options until one fits, lock it, then reshape it by hand |
| Map a story location | Novelist | Open a city as a sub-map of the world and draw its districts and streets |
| Track a journey | Novelist | Draw a character's route across levels and link each stop to a chapter note |
| Generate with AI | Novelist, agent | Ask an AI agent to write or change a `.zyxm` file (generation options before locking; features and edits after), then refine the result by hand |
| Build a TTRPG map | Game master | Generate or draw a campaign world, region or city, mark sites and routes, and link them to session notes |
| Look up a place | Reader of the vault | Click a city on the map to open its note, or see the map from a note |

**Test maps (acceptance tests for v1)**

- **Thettana** (world level): a whole planet with continents, seas, mountain ranges, rivers, climate zones and major cities.
- **Zoey Nyxx's city** (city and district levels): the city she travels through in Book 1, as a sub-map of Thettana, with districts, streets and her route through it.

## Platform and constraints

Zyx Maps v1 is a desktop-only Obsidian community plugin in a single repo, released as open source.

| Decision | Choice | Why |
| --- | --- | --- |
| Platform | Obsidian desktop (Windows, macOS, Linux) | Keeps decisions simple; no standalone app |
| Mobile | Maybe later | Mobile limits must not cap features in v1 |
| Repo | One plugin repo | Speed first; the engine lives in its own folder so it can become a library later |
| File extension | `.zyxm` | Matches the Zyx family (zyxd, Zyx Plot) |
| License | MIT | MIT allows reusing algorithms from Azgaar's MIT-licensed generator |
| Azgaar's generator | World generation is adapted from its code ([ADR 0009](adr/0009-azgaar-based-world-generation.md)), with its notice kept and credit given | Its worlds are the quality bar; its MIT license allows reuse with credit |
| Runtime | Local only | No hosting cost; AI agents run against local files |

The plugin must follow Obsidian's community plugin guidelines so it can be listed in the community directory.

## Core concepts

A map is a set of typed features saved in a `.zyxm` file, and zooming past a level's limit opens a linked sub-map one level down.

```
World     Thettana: continents, seas, climate
  │ sub-map
Region    Optional: a kingdom or coast in the world
  │ sub-map
City      Zoey Nyxx's city: districts, walls, roads
  │ sub-map
District  Streets, buildings, landmarks
```

Each level is its own `.zyxm` file. A sub-map is pinned to an area of its parent and inherits its coastline, rivers and height. Zoom within a level is smooth; zooming past a level's limit opens the linked sub-map.

- **Map document (`.zyxm`):** one map at one level, saved as readable text. It records features, not pixels. The syntax is new: it follows zyxd's conventions where they make sense, and differs where a change works better for maps.
- **Level:** world, region, city or district. Every project starts at world level; a region level is optional, made only where more detail is wanted. Within a map, zoom is smooth like zooming an SVG, and small markers such as villages appear only as you zoom in.
- **Sub-map:** a child map pinned to an area of its parent. The parent shows that area as clickable, and the child inherits its coastline, rivers and elevation as fixed edges.
- **Feature:** a typed object such as a landmass, sea, river, mountain range, forest, biome, road, route, settlement, border, label or marker.
- **Layer:** a group of features that can be shown, hidden or locked together (terrain, water, political, routes, labels, story).
- **Generate, then edit:** every map goes through two steps. In step 1 it is generated from a seed and generation options, as many times as wanted. Locking it makes it final: in step 2 it is edited by hand and never generated again. Hand edits to generated features are saved as overrides on the locked snapshot.
- **Style:** how a map looks (parchment, atlas, ink) is kept apart from its data, so one map can be rendered in several styles.
- **Story link:** any feature can link to a vault note, such as a city to its wiki page or a route stop to a chapter.

## Functional requirements

v1 has 25 Must requirements (G7 was removed by ADR 0009) across six areas; Should and Could items are cut first if the schedule slips.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| G1 | Generation | Generate a world from a seed and generation options: elevation, land and sea, mountains, rivers, lakes, climate, biomes, with a different kind of world (world type) for each seed unless an option fixes it | Must |
| G2 | Generation | Place settlements and connect them with roads; make states, provinces, religions, routes and markers | Must |
| G3 | Generation | Generation options (world type, amount of land, numbers of cultures, states, towns, religions) are set in a panel and saved in the `.zyxm` file; each can be left random | Must |
| G4 | Generation | Two steps: generate as often as wanted, then lock the map to edit it. A locked map is never generated again, and its edits are never lost to generation. A map can also start empty, for drawing by hand | Must |
| G5 | Generation | Generate a city sub-map from its locked parent area: walls, districts, main streets | Should |
| G6 | Generation | Generate a name for every place the file doesn't name, with a different sound for each culture or region; generated names stay editable | Must |
| G7 | Generation | ~~Place named features from seed hints~~ Removed by ADR 0009: on a locked map, places are named, moved and drawn by hand or by an AI agent | — |
| D1 | Drawing | Paint land and water with a brush; coastlines are traced as vector shapes | Must |
| D2 | Drawing | Draw rivers that taper and can snap to flow downhill | Must |
| D3 | Drawing | Place mountains, hills and forests with stamps and scatter brushes | Must |
| D4 | Drawing | Draw roads, paths and sea routes by type | Must |
| D5 | Drawing | Draw borders and named regions | Should |
| D6 | Drawing | Place labels, including labels that follow a curve | Must |
| D7 | Drawing | Select, move, edit and delete any feature, with undo and redo | Must |
| D8 | Drawing | Custom stamp sets, possibly drawn in zyxd | Must |
| Z1 | Zoom | Pan and zoom smoothly within a map, as when zooming an SVG: coastlines, rivers and ranges scale, and small markers such as villages and mountain icons appear as you zoom in, as on Google Maps | Must |
| Z2 | Zoom | Select an area of a map to create a linked zoom-in map that inherits the outer map's main outlines, then fill in its detail | Must |
| Z3 | Zoom | Open a sub-map by zooming in or clicking its area, and go back up | Must |
| Z4 | Zoom | Breadcrumb of the current path (Thettana › region › city) | Must |
| Z5 | Zoom | Hold a shortcut key (such as Ctrl) on an outer map to outline every linked inner map | Must |
| O1 | Obsidian | `.zyxm` files open in a Zyx Maps editor view | Must |
| O2 | Obsidian | Embed a map, or one area of it, in a note with a code block | Must |
| O3 | Obsidian | Link any feature to a note; clicking opens it; the note's backlinks include the map | Must |
| O4 | Obsidian | Journey layer: a route whose stops link to chapter notes | Should |
| O5 | Obsidian | Read scene locations from Zyx Plot to draw a character's journey | Could |
| A1 | AI | Documented `.zyxm` syntax an AI agent can write without the UI | Must |
| A2 | AI | Validation with clear error messages, so an agent can fix its own output | Must |
| A3 | AI | Reload when a `.zyxm` file changes outside the editor; regenerate if the map is still in step 1 | Must |
| A4 | AI | Command-line tool that renders a `.zyxm` file to SVG without Obsidian | Could |
| E1 | Export | Export a map or an area to SVG | Must |
| E2 | Export | Export to PNG at a chosen resolution | Must |
| E3 | Export | Map styles, with at least one parchment style in v1 | Should |

## Non-functional requirements

These are proposed targets; the spike turns them into measured numbers before the ADRs are written.

| Quality | Target |
| --- | --- |
| Responsiveness | Pan and zoom at a smooth frame rate on a mid-range laptop with a full Thettana map open |
| Generation time | A world map generates in seconds, off the main thread, with progress shown |
| Determinism | The same seed and generation options always give the same map in one generator version; a locked map never changes |
| File format | `.zyxm` is plain UTF-8 text, readable in any editor, with small diffs for small changes |
| Versioning | Every file states its format version; older files keep opening after upgrades |
| Data safety | No change is lost on crash or close; writes are atomic |
| Privacy | No network calls and no telemetry; everything stays in the vault |
| Testability | Generators and the parser are tested headlessly; renders are checked against saved SVG snapshots |
| Accessibility | Every tool reachable by keyboard; works in Obsidian light and dark themes |
| Licensing | All dependencies have licenses compatible with MIT; reused algorithms are credited |

## Milestones

Each milestone ends with something visible on a test map, so progress is checked against Thettana or Zoey Nyxx's city rather than against a task list. No dates are set yet.

1. **M0 Spike:** a throwaway prototype that tests zooming across two levels, the renderer and a draft `.zyxm` format. Output: findings for the ADRs.
2. **M1 Format and render:** parse `.zyxm`, validate it, and show a hand-written Thettana outline in an Obsidian view (drawn with PixiJS, ADR 0003), with export to SVG.
3. **M2 World generation:** generate Thettana from a seed and written intent: terrain, rivers, climate, settlements, roads. (Since ADR 0009: from a seed and generation options, adapted from Azgaar's generator.)
4. **M3 Drawing tools:** land brush, rivers, stamps, roads, labels, selection, undo; hand edits survive regeneration. (Since ADR 0009: hand edits are made on a locked map, which is never regenerated.)
5. **M4 Sub-maps and zoom:** create Zoey Nyxx's city as a sub-map of Thettana, with smooth zoom and drill-down.
6. **M5 Obsidian links and export:** note links, embeds, journey layer, SVG and PNG export.
7. **M6 City generation and polish:** city generator, a parchment style, docs for AI agents; first public release.

## Success criteria

v1 is done when every item below is true for both test maps.

- [ ] Thettana is generated from a seed and generation options, and a world of each world type can be made.
- [ ] Thettana is locked, refined by hand, reopened after a plugin update, and every hand edit is still there.
- [ ] Zoey Nyxx's city opens from Thettana by zooming in, and its coastline and rivers line up with the parent.
- [ ] Zoey's route through the city is drawn, and each stop opens its chapter note.
- [ ] An AI agent writes a valid `.zyxm` map from a plain-language brief, using only the format docs.
- [ ] Both maps export to SVG and PNG at print quality.
- [ ] The plugin passes the Obsidian community plugin review.

## Risks

The biggest risk is the zoom model: if world-to-city zoom feels broken, the product's main promise fails, so M0 tests it first.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Zoom across levels feels disjointed | Main promise fails | Spike two levels in M0 before any ADR is final |
| Large maps render slowly | Editor unusable on big worlds | Spike Canvas/WebGL against SVG; keep SVG for export only |
| Generated worlds don't fit what the author wants | Generation feels random | Generate as often as wanted, steer with options, then reshape by hand after locking |
| Hand edits clash with regeneration | Lost work | A locked map is never generated again (ADR 0009); overrides apply to its fixed snapshot |
| Scope grows (Inkarnate-level brushes, many styles) | v1 never ships | Must/Should/Could priorities above; cut Could first |
| GPL code borrowed by mistake | License conflict with MIT | Check every reused algorithm's license and credit it |

## ADRs to follow

1. Zoom model: nested sub-maps vs continuous refinement
2. Source format: `.zyxm` syntax, with SVG as an export only
3. Renderer: Canvas/WebGL vs SVG for editing
4. Code layout: one plugin repo, engine kept in its own folder
5. Generation pipeline and the AI constraint layer (decisions 4–7 superseded by ADR 0009)
6. Overrides: how hand edits survive regeneration (narrowed by ADR 0009)
7. Generate, then lock and edit; world generation adapted from Azgaar's generator (ADR 0009)
