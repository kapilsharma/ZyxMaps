# M6: City generation and polish

Status: in progress · Dec 8, 2026

Goal (PRD): city generator, a parchment style, docs for AI agents; first public release (G5, E3, A1; success criteria).

Rules from the ADRs and the PRD:
- Generation is deterministic from the seed and the file, runs in the worker, and its result is cached (ADR 0002, 0005). What the author wrote is kept; generation fills in around it.
- A city map generates inside the coast and rivers it inherits from its parent (ADR 0001).
- No GPL code. Watabou's Medieval Fantasy City Generator (TownGeneratorOS) is GPL-3: none of its code is used, ported or paraphrased. The city generator is written for Zyx Maps from the general idea of such generators (Voronoi cells, small in the middle).
- Publishing a release, or a pull request to Obsidian's plugin directory, is outward-facing: it waits for human review.

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 6.1 | City generator | Districts, a wall with gates, main roads and streets on city maps, inside the inherited land and around its rivers; the author's districts kept as drawn, named ones placed by their hint (G5) | Done |
| 6.2 | Parchment style | A second built-in style, chosen per map (`style:`) or as the project's default; in the editor, embeds and exports (E3) | Done |
| 6.3 | Docs for AI agents | One guide to the `.zyxm` format an agent can write maps from, with the CLI to check and render them; tried by writing a map from the guide alone (A1, A4) | Done; the agent trial passed |
| 6.4 | Release readiness | Obsidian's plugin guidelines (no `innerHTML`, styles in CSS, command names, settings), README, `versions.json`, release build; the internal APIs listed | Done locally; publishing waits for human review |
| 6.5 | Acceptance | The PRD's success criteria for v1, checked on Thettana and Zoey Nyxx's city | |

## Decisions made during M6

- **City generation** (slice 6.1, `src/engine/generate/city.ts`): city maps now generate (world and region maps already did; district maps do not yet). The steps:
  - The centre goes towards the districts the author drew (else the middle of the map), on the river if there is one, since a city grows at its crossing.
  - Cells are a Voronoi diagram of about 250 points, close together within the wall's radius (24 % of the map's shorter side) and spread out beyond it. They are cut to the inherited land, with the rivers taken out.
  - Inner cells are those within the wall's radius, plus every cell in a district the author drew.
  - Districts the author drew keep their outline and cells. A district named without points is placed by the words in its hint: north or south bank, river mouth, harbour, between the bridges, centre, edge. `generate district(count=N)` adds N more: market, temple, craft, residential, noble. They spread out from each other, then grow a ring of cells at a time.
  - Outside the wall come slums near it, then farmland, one district per side.
  - The wall goes round the inner cells. It breaks where it meets the sea, but runs across a river (a water gate). A wall the author named without points (`wall is wall(gates=4)`) gets this line. Otherwise a generated wall is added.
  - Main roads run from the centre, through each gate, to the edge of the map over land. A gate facing the sea has no road beyond it.
  - Streets are the straightest chains of cell edges inside the wall, up to `generate road(kind=street, count=N)`, never in water.
  - Districts get names by kind (… Market, … Close, … Docks, … Hill, … End, … Row, … Ward, … Fields, … Keep). Words come from one of the generator's culture sounds, picked by the seed.
- **One generator version for both** (`zyx-gen 0.3.0`): the cache key and result carry the same version whichever generator ran, so worlds generated before this change are generated again once.
- **Rivers on city and district maps have a real width:** 2 % of the map's shorter side × `width=` (default 1.2), in map units, instead of a few screen pixels. On a city, the Silverrun is a river to build bridges over, not a line. The generator cuts its cells with the same width. Walls are drawn three times as thick as a road. Farmland and slums have their own tints.
- **Old Town refreshed:** with Zyx generated, the district map's inherited outlines were out of date (ZYXM036). They were refreshed, and now include Zyx's generated districts, wall and streets in its area. The test map and its fixture are the same file again.
- **Neighbour maps load over several frames:** with generated cities, a neighbour has more to build, and its load went from 50–67 ms to 83–117 ms in one frame. Building, first drawing and loading now happen in separate frames: back to a worst frame of 67 ms over the whole drill-down (1772 frames, median 16.7 ms, p95 17.0 ms, p99 18.6 ms). Building the geometry off the main thread (ADR 0001, decision 5) is still open.

- **Styles** (slice 6.2): two built in, `atlas` (as before) and `parchment`. Parchment has:
  - brown inks on old paper;
  - land shaded by height only, in sepia;
  - three ripple lines in the sea along every coast;
  - paper grain with stains over the map, under the names;
  - Palatino for names.

  How a style is chosen:
  - A map picks one with `style: parchment` in its frontmatter. Otherwise it uses its project's `style` in the `.zyxmaps` file. Otherwise it uses atlas.
  - Changing the project file redraws the open maps that have no style of their own.
  - An unknown name is a warning (ZYXM038, with "did you mean") and the map is drawn in atlas.
  - The export dialog can override the style for one export ("The map's (parchment)", or another); the file keeps its own.

  Embeds, SVG and PNG exports, the editor and the neighbour maps of the drill-down all draw each map in its own style.

  Where the paper grain comes from:
  - In the editor, a 512 px tile, drawn once per renderer and repeated without seams.
  - In SVG, `feTurbulence`. A browser draws it the same way, though not texel for texel like the editor.

  The style is not part of generation, so changing it never regenerates. More styles (ink, a user's own) can come later; the PRD asks for one parchment style in v1.
- **City and district rivers as water:** on city and district maps a river is drawn as water with inked banks, in the colour of the sea it runs into. On world and region maps it is still a tapered line.

- **The guide** (slice 6.3): [ZyxMapsDocs/zyxm-for-ai.md](../zyxm-for-ai.md) replaces the spike's draft syntax. It is one page that covers:
  - the workflow and the syntax;
  - frontmatter, sections and layers, geometry;
  - what generation does at each level, and which attributes and hint words it reads;
  - every feature type with its attributes and values;
  - overrides, child maps, links and journeys, styles;
  - every problem code;
  - two complete examples and rules of thumb.

  The type tables are generated from the validator's own tables. A test ([tests/guide.test.ts](../../tests/guide.test.ts)) keeps the guide in step: its complete examples must check without errors, and it must name every feature type and every problem code in the source. The README points agents at it.
- **The command line does what the plugin does** (A4):
  - `zyxm render` now generates (world, region and city maps) and draws in the map's or the project's style, so an agent sees what a person sees in Obsidian. `--no-generate` draws the file alone; `--style` overrides the style. Overrides left without a feature are reported (ZYXM033).
  - New: `zyxm refresh child.zyxm` writes or refreshes a child map's `inherited(...)` section from its parent as shown, generated content included.
- **A child map written by hand** (`parent:` and `area:` but no `inherited(...)` yet) was silently left without its parent's coasts and rivers. Now:
  - `zyxm check` warns (ZYXM036, "run `zyxm refresh`"), and the plugin shows the same warning with its Refresh button;
  - the refresh adds the section after the intent, before the map's own layers.
- **Seas named without points are placed** (found by trying the guide): `inner_sea is sea(name="Inner Sea", hint="inside the crescent")` was never drawn or named, in the M2 Intent world too.
  - Such a sea now gets an area of open water at the place its hint, region or neighbours suggest. "between orvane and kesh" puts it between the two. "inside the crescent" or "enclosed by aurelan" puts it at that landmass's middle. A hint word matches a feature's id, its name, or a landmass's shape. With none of these, it goes to the open water farthest from land.
  - The area keeps two cells off the coast, so it never covers land. `size=` sets how far it reaches.
- **No slivers in inherited sections:** pieces of an area that clipping leaves along the edge of a child's area, under 0.1 % of it, are no longer copied into the child. Old Town lost one (a second piece of Luceravia Close), and Thettana's new Inner Sea area left Zyx unchanged.

- **Release readiness** (slice 6.4), checked against Obsidian's guidelines for community plugins:
  - **No `innerHTML`:** an embed's SVG is parsed with `DOMParser` as SVG and imported, not set as HTML.
  - **No inline styles:** positions, sizes and fades go through `setCssStyles`, and the view's sea colour through a CSS variable set with `setCssProps`.
  - **Already fine:** no `console.log`, no default hotkeys, command names without the plugin's name, no settings tab (none needed), `this.app` everywhere.
  - **`minAppVersion` 1.7.2** (was 1.5.0): the plugin awaits `revealLeaf`, which returns a promise from 1.7.2. `versions.json` matches.
  - **The README** is rewritten for v1. It has a section for the plugin's reviewers: desktop only, no network, the disk cache through `vault.adapter` (a dot-folder the vault API does not see), and the two internal APIs for backlinks, which are used defensively and undone on unload.
  - **A release workflow** ([.github/workflows/release.yml](../../.github/workflows/release.yml)). A pushed version tag runs the tests, checks the tag against `manifest.json` and drafts a GitHub release with `main.js`, `manifest.json` and `styles.css`. Nothing is published until a maintainer pushes a tag and publishes the draft.
  - **The M0 spike code is removed** (`spike/`, 31 files; it stays in the git history), as CLAUDE.md asked once its parts were ported. Its findings stay in `ZyxMapsDocs/spike/`.
  - **Still waiting for human review:** pushing, tagging the release, and the pull request to `obsidianmd/obsidian-releases`. Also check `authorUrl` in `manifest.json` (`https://github.com/kapilsharma`): it must be the maintainer's real GitHub page.

- **Answers from review (2026-12-08):**
  1. Line widths should get thinner as you zoom out. A river or road that is a line on the world needs real width and shape at city level, such as a rounded delta where a river meets the sea. Both are important, and both are for later (see Ideas for later).
  2. A dropped frame when a neighbour loads during a switch is acceptable (ADR 0001, decision 5, stays open). A project with 100+ child maps must never freeze.
  3. The error in the vault's working copy of Thettana (an empty `story is layer(locked=yes):`) is fixed and left uncommitted. The test maps are temporary; a new, generated Thettana will be made for the story.
  4. The agent trial of the guide: go ahead.
- **`zyxm` reports a missing file** as `file: no such file` (exit 2) instead of a stack trace.

- **The tutorial** (asked for in review, 2026-12-08): [ZyxMapsDocs/tutorial/](../tutorial/HOME.md) is written for someone who opens Zyx Maps for the first time.
  - Chapters: first map; describe and generate (and what to do when you don't like it); change the map by hand; work with an AI assistant; cities and sub-maps; notes, journeys, styles and export. `tools.md` is the reference for every tool, key and command.
  - [tools/bench/tutorial-check.mjs](../../tools/bench/tutorial-check.mjs) follows it in Obsidian and takes its screenshots.
  - CLAUDE.md now has the rule: every user-visible change updates the tutorial and re-runs that check.
- **Found by walking the tutorial, and fixed:**
  - **A new project's world was a drawn seven-sided island.** It was big enough to switch land generation off, so describing the world changed nothing. New projects now start from intent: a named continent without points, a few islands, forests, rivers, villages and a capital, with comments that say what to change.
  - **"New seed for this map" could not be undone.** It is now one undoable edit: Ctrl+Z brings the old seed back.
  - **A new sub-map was out of date the moment it was made.** Its area was written to 0.1 unit, but its outlines were cut with the unrounded area of the drag. The area is now rounded first.
  - **City generation crashed** ("Unable to complete output ring") on 5 of 603 trial cities, when polygon-clipping met a nearly degenerate cell. Every clipping step now retries on a 0.01 grid and, failing that, leaves out only that piece: 0 of 603 fail.
  - **A new city map had nothing to generate:** no streets, no named districts. New child maps now start with an intent to fill in, and cities with `generate district(count=5)`, `wall is wall(gates=4)` and `generate road(kind=street, count=60)`.
  - **The empty-map message** still said generation "comes with M2". It now says how to describe the map.
- **Observations from walking the tutorial, chapter 2** (2026-12-08). The tester wrote "no islands in between" and "a wide sea" in the intent and expected the map to change; moved an island and saw only its coastline move; and asked for a way to stop the map changing once it is right. Review chose the snapshot lock and "land carries its contents" (asked as two questions).
  - **The intent:** the generator reads only a few intent words (ADR 0005: no AI at runtime). When the intent changes and the map cannot follow, a notice says so after the typing stops, and how to change the map instead. **Copy map for an AI assistant** copies the map with a request to make its lines match its intent. The tutorial explains sentences and lines, with this example.
  - **Moving land:** a landmass gets `shift="dx,dy"` (on its line, or its override for a generated one). After generation and overrides, `applyShifts` (`src/engine/generate/shift.ts`) moves the outline, the relief cells inside it, and every feature the generator placed on it (most of its points inside). The author's own features with coordinates on it are moved in the text by `moveLand`. Alt-drag moves the outline only, as before. `shift=` is left out of the generation text, so a move never regenerates. Edits to a shifted feature are written as before the shift (`unshifted`, and `overrideAnchor` subtracts it), so they stay attached. Sub-maps of moved land are not moved with it; their outlines show as out of date (ZYXM036).
  - **Locking:** [ADR 0008](../adr/0008-locked-maps.md). `generation: locked`, and the snapshot in `<map>.locked.json` next to the map (`src/engine/lock.ts`). Commands **Lock generated map** and **Unlock generated map**; ZYXM039 (snapshot missing), ZYXM040 (asked for after locking). Read by the view, `displayModel` (embeds, neighbours, child maps) and the CLI.
  - **Coastlines of more than 400 points had no handles** (every generated continent and island has 400–1500), so their points could not be dragged. Handles now show on outlines of any length once their points are 10 px apart, and only those in view are drawn. The inspector says to zoom in when they are not shown yet.
  - **Moving a hand-drawn island left rivers and colour behind** (found while walking the tutorial, Lokahonoa). The view merges the same authored model twice; the merge moved the authored land's outline in place, so the second merge moved it again and chose what to carry from the moved outline. Every feature is now copied before it is moved. Rivers that start on the land but run on past the coast (fewer than half their points on it) now move with it too. Tests: `tests/shift.test.ts` (twice-merged, move → coast edit → move, hand-drawn, rivers past the coast; the twice-merged test fails on the old code), and `tutorial-check.mjs` moves an island again after a coast edit and moves the brush-painted island (it fails on the old code), and now reports PASSED/FAILED.
  - **The inspector took the keyboard with it:** after an edit redrew the inspector while its name box had focus, keys stopped reaching the map. Focus now goes back to the map.
- **Seeds** (observations from walking the tutorial, 2026-12-08, after Azgaar's "New Map!" button). A seed was always random: a new project's world 0–99,999, a new sub-map 0–999,999, and "New seed" 0–999,999, all from `Math.random`. The **New map project** dialog now has an optional **Seed** field (empty: random; a whole number of up to 9 digits). A **dice** button at the top right of every map does what "New seed for this map" does (one undoable edit; refused while locked). `tutorial-check.mjs` now creates Eldmoor with seed 48213, so the tutorial's world and screenshots are the same on every run, and presses the dice button.
- **Island shapes and sizes** (observations from walking the tutorial, 2026-12-08: "islands are mostly circular, and nearly equal"). A round island was one big hill with four small ones near its middle, and `generate landmass(count=4, size=small)` made four islands of one size. Now (generator 0.4.0):
  - Every requested landmass is 0.9–1.12 times (so a medium island never outgrows a large continent) its size's radius, and `generate landmass` without `size=` mixes sizes (tiny, small, a few medium). New projects start with `generate landmass(count=4)`.
  - `round` and `island` are a core stretched 1.3–2.3 times at a random angle, with 4–6 lobes and up to 2 bays; `ragged` has 8–11 smaller lobes and 3–5 bays; `long` is tilted up to about 35°; `peninsula` narrows from a broad base to a point. `ragged`, `peninsula` and `island` were accepted before but drawn as `round`.
  - Measured as the ratio of an outline's principal axes (1 for a circle): the mean was 1.08–1.12 before, 1.26–1.54 now (test `generated islands differ in size and are not round`).
  - Side effect found by the tests: a `place=lake-shore` town had a lake only when the relief happened to hold one (the Intent map lost its lake with the new shapes). A basin is now dug in the lowlands of its named land before water is traced; it stood by a lake for 24 of 24 seeds tried.
  - Two more found by the tests: a tilted `long` land at `far-south` could be raised off the map (its hills are now kept inside it), and two named lands joined through the starting pattern's land shared one outline, so one of them got none (they are now cut apart by a strait: `separateRequests`). Every named land of the Intent map got land for 16 of 16 seeds.
  - Maps that are not locked look different after this update; locked maps do not change.
- **Generation as good as Azgaar's** (observations from comparing with Azgaar's generator, 2026-12-08). Every new world should be a different kind of world, and as good as Azgaar's Fantasy Map Generator, with states, provinces, religions, routes and markers. Generation options go in a right-hand panel; the left edit toolbar stays as it is; the panel is hidden on a locked map. From now on, work is tracked as GitHub issues (#1–#13), and commit messages carry the issue number. [ADR 0009](../adr/0009-azgaar-based-world-generation.md) (accepted, issue #1): every map has two steps, generate (as often as wanted, from options and a seed) then lock and edit (never generated again, no unlock), and world generation is adapted from Azgaar's MIT code. The PRD was updated to match (G1–G4, G7 removed, A3, determinism, success criteria, risks). Issue #11 was closed as no longer needed.
- **#2 and #3, the first adapted code** (2026-12-08). Azgaar's grid (lattice), heightmap generator and its fourteen world types are adapted into `src/engine/generate/world/` (generator 0.5.0). Mechanical changes only: a seeded random function instead of `Math.random`, sizes passed in instead of global options, two d3 helpers written out, no precreated heightmap images. One choice beyond that: the Voronoi diagram is our `graphFromPoints` (the same Delaunator method, with our own ring of outside points), which keeps Azgaar's row-by-row cell order, so his `findSlot` and `Invert` work unchanged and the rest of our pipeline can use the cells. A map that asks for no land of its own is a random world: the seed picks the type with Azgaar's weights, and its land may reach the map edge. The steps after the heightmap are still ours until #4–#7. `THIRD-PARTY-NOTICES.md` (written by `tools/third-party-notices.mjs`) holds Azgaar's license and those of the 11 bundled packages; Azgaar's full license is also kept in `main.js` by a `/*!` comment. Each world type runs in under 0.1 s for the heightmap and 0.2–0.7 s for the whole world. Tests: `tests/world.test.ts`.
- **#4, Azgaar's physical steps** (2026-12-09, generator 0.6.0). A random world now takes from adapted Azgaar code: the markup of oceans, lakes and islands with distances from the coast; deep-depression lakes and lakes that break through to the sea; the map's place on the globe and a random climate (Azgaar's rolls for equator and pole temperatures and precipitation); temperature; precipitation by winds; the packed graph (a finer network on land and coasts, with Azgaar's own Voronoi code); rivers (depressions filled, flux, lake outlets, confluences, downcutting, meandering, widths); biomes. Left out, as they belong elsewhere: names (#5), Azgaar's editing APIs (a locked map is edited with our tools), locked-river merging, ice (glaciers come as the Glacier biome; icebergs and coastline curves are drawing, #9), relief icons (#9). `adapter.ts` hands the result to our cultures, settlements, roads and names: the packed graph as our CellGraph (polygons turned to our orientation, neighbours across each edge), Azgaar's precipitation divided by 12 into our scale, his biomes mapped onto ours, river half-widths as our width factors (0.35 + 1.2 × offset). Rivers are drawn at a fixed width on screen until #9; a random world shows all of Azgaar's rivers (100–200), and `generate river(count=)` does not limit them. One file differs from Azgaar's layout: `climate.ts` holds his three short coordinates, temperature and precipitation files. Tests in `tests/world.test.ts`: no `Math.random`, the same seed gives the same world, features cover every cell, rivers step between neighbours (or through a lake) and widen downstream, glaciers only where it freezes, colder toward the poles and up high. A whole world takes 0.1–0.6 s.
- **#5, Azgaar's cultures, population and names** (2026-12-09, generator 0.7.0). A random world now takes from adapted Azgaar code: how well each cell suits people and its population; about 12 cultures from a culture set rolled with Azgaar's weights (all-world, European, oriental, English, antique, high fantasy, dark fantasy, random), placed by each culture's homeland preferences, typed (naval, highland, river, lake, nomadic, hunting, generic) and spread by their costs; names of cultures, rivers, lakes and islands. Settlements and forests are named off the base of the culture whose land they are on (a capital gets a short name), as Azgaar's plain mode does, until #6 adapts his towns.
  - **Decided in review:**
    - **Name lists:** 73 of Azgaar's 80 are shipped. The 7 built from the vocabularies of other authors' invented languages are left out: Quenya, Sindarin, Khuzdul (`dwarven`), Black Speech (`orc`), Dothraki, High Valyrian and Dovahzul. Halfling, goblin and human-generic are kept, as they only imitate a style. Zyx Maps' own six lists (`aurelic`, `northern`, `steppe`, `isles`, `desert`, `sylvan`) are bases too.
    - **Name engine:** Azgaar's classic, sound-only generator (his plain "chain" mode). His meaning layer (grammar, dictionaries, names such as "Blackwater Keep") would have added about 1.5 MB of data; it can come later as its own issue.
  - **Replacements in the culture sets**, for the dropped lists: quenya and sindarin speak `sylvan`, dwarven `northern`, orc `goblin`, dovahzul `serpents`, dothraki `mongolian` and valyrian `aurelic`. Culture names from other authors' worlds are renamed: Quenian is Aelvar, Eldar Sylvaine, Khazadur Stonvar, Durinn Dunmar, Uruk Grakhul, Ugluk Ogrund, Anor Aster, Rohand Rodmark, Dulandir Tarkhai, Valyr Velmir, Khalasar Kharvan, Aj'Snaga Aj'Sseth.
  - **Moved:** religions to #6/#7. Azgaar generates them after towns, states and roads, which they spread along.
  - **Left out:**
    - sea names, as seas are not map features yet;
    - personal names and deities, which come with religions;
    - the goods bonus to population (Azgaar's economy);
    - culture colours and emblems (#9);
    - locked cultures and the editing APIs.
  - **Files:** `world/population.ts`, `cultures.ts`, `culture-sets.ts`, `names.ts` (three short Azgaar files in one, like `climate.ts`), `corpora.ts`, `toponyms.ts` and `name-bases.ts`. The data file is written by `node tools/name-bases.mjs` from the clone. A feature's `culture` attribute is now the culture's name, such as `Angshire`.
  - **Tests in `tests/world.test.ts`:**
    - the same seed gives the same cultures and names;
    - every culture speaks a shipped base, has its centre on habitable land, and has a unique name;
    - only peopled land has a culture;
    - every river, lake and island has a name;
    - the 7 lists and the canon culture names are absent;
    - a random world's features get unique names in their cultures' tongues.
  - **Bundle:** `main.js` grew from 1.09 to 1.66 MB. The name lists counted twice, because the generator was bundled for both the worker and the main-thread fallback.
- **Main-thread fallback removed** (2026-12-09, decided in review of #5). Desktop Obsidian always has Web Workers, so the fallback in `src/plugin/generator.ts` only put a second copy of the generator into `main.js`. A worker that fails now rejects its requests, which the view lists as a problem, and the next request starts a new worker. `package.json` marks the code free of side effects (`"sideEffects": false`), so esbuild drops the generator steps that plugin code does not use. `main.js`: 1.66 MB to 1.26 MB.
- **#6, Azgaar's towns, states and provinces** (2026-12-09, generator 0.8.0). A random world now takes from adapted Azgaar code:
  - **Towns (his burgs):** a capital for each state, then his automatic number of towns (about 200–900 by land), and ports. Each town gets its population, citadel, walls, shanty town and temple, then its group (capital, city, fort, monastery, village, hamlet, town) and a name in its culture's tongue.
  - **States:** about 18, grown from their capitals, normalized, with their neighbours, statistics and forms (duchy to empire, republic, union, anarchy, with his special names by culture, such as khanate, shogunate, caliphate) and full names ("Kingdom of Preia", "Oglawakpian Empire").
  - **Provinces:** about one for five towns, with wild territories, islands and colonies.
  - **Options rolled as Azgaar does:** state count gauss(18, 5), province ratio gauss(20, 10), automatic town count.
  - **Naming:** states and provinces are named as in Azgaar's classic code, from his history (commit 9db40a52): his current naming of lands needs the meaning layer we did not port.
  - **In our map:** towns are settlements with `kind` and `population`; groups our format lacks take the nearest kind (monastery → village; caravanserai and trading post → town; a town that is a port → port) until #8. States are `region` features (empire, kingdom, duchy or realm by their form), one per part over the sea; the other parts carry the name at rank 5. Provinces are `region` features of kind `province` with `display=none`, as Azgaar hides them by default: a region's tint is drawn at every zoom, and a hundred provinces on top of the states made the map unreadable.
  - **Name lists:** Zyx Maps' own six lists had only about 30 names each, so a culture speaking them repeated town names. `world/own-bases.ts` adds about 70 invented names to each, for random worlds only; other maps keep their names.
  - **Waits for #7:**
    - roads (the connectivity that raises a town's population, plazas, caravanserais and trading posts);
    - religions (theocracies, temples in them);
    - Azgaar's development (tribal forms).
  - **Left out:**
    - vassals and diplomacy, past wars, economy, military, emblems;
    - state colours and poles (#9);
    - the links to Watabou's city generators, which would be network calls.
  - **Tests in `tests/world.test.ts`:**
    - one town to a cell, on peopled land, in the state of its cell, with a group, people and a name;
    - nearly all town names unique: Azgaar accepts a repeat after 12 draws, and the pipeline draws those again;
    - ports on a coast or a river;
    - a capital for each state, held by it;
    - state names unique, each with a form;
    - every land cell of a state with provinces has one in that state;
    - a random world's map has towns with populations, state regions and hidden province regions.
  - **Speed:** a whole world takes 0.24–0.63 s.
- **#7, Azgaar's routes, development, religions and markers** (2026-12-09, generator 0.9.0). A random world now takes from adapted Azgaar code, in his order (routes, development, religions before the towns' details; route names after them; markers last):
  - **Routes:** main roads between capitals, trails between all towns and sea routes between ports, each over the Urquhart graph of its towns and the cheapest path (existing roads cost half, so roads merge). Sea routes keep to coasts, follow navigable rivers and avoid frozen seas. Each route has a name ("Shefract road", "The Shrouded Twilight road"). A town's population now grows with the roads through it.
  - **Development:** how advanced the people of each cell are, which gives tribal forms (tribe, chiefdom, horde, tribal council, clans union, shamanate) to states whose capital is still pre-Bronze Age.
  - **Religions:**
    - a folk religion for each culture, or one for each ancestry, so all the elves share one;
    - organized religions and cults founded in big towns (Azgaar's gauss(6, 3) of them), and heresies at their edges;
    - each with a form, a deity and a name;
    - organized ones spread along roads, within their culture or state or everywhere;
    - a state religion makes a theocracy, with his special forms by culture (diocese, eparchy, caliphate…), and temples in its towns.
  - **Markers:**
    - 34 of Azgaar's types, picked by terrain, people, roads and religion, each with a name and a legend.
    - Left out are his four types whose candidates come from his economy (guild halls, mines, merchant houses, customs houses) and the adventuring party's pin.
    - The trade weights of bridges, inns, brigands, pirates and fairs are left out, so those are drawn evenly, as his own code does when no trade is known.
    - A battlefield names no war (his history is not adapted).
    - The dungeon and the encounter link to web pages in Azgaar. Here they are plain text: Azgaar's own offline encounter, and "An undiscovered dungeon".
  - **Name early:** religions are named after towns that have no name yet, so `Toponyms.nameOf` names a town early, with the same draw it would get later.
  - **Deities** have short names from their culture's place list, Azgaar's own fallback for a list without personal names (we ship none).
  - **In our map:**
    - Routes are `road` features: main roads `road`, trails `path`, sea routes `sea-route`. They carry their names, shown from 6× (roads) or 12× zoom. Our own road network is not made for a random world; roads the file names are still laid.
    - Markers are `marker` features with a name and their legend in `text`, at rank 3. Each takes the nearest of our eight icons until #8 adds Azgaar's.
    - Religions are not map features yet (#8).
  - **Left out:** Azgaar's economy (goods, markets, production, trade, taxes, plazas, so no caravanserais or trading posts), history and wars, military, diplomacy, emblems, colours (#9).
  - **Tests in `tests/world.test.ts`:**
    - routes step between neighbours, and land routes stay on land;
    - development only where people live, and towns past the foragers;
    - one folk religion per culture or ancestry, an organized religion, heresies of organized religions, religions only where people live;
    - markers one to a cell, named, with plain-text legends and no web links;
    - a random world's map has road, path and sea-route features and markers with icons and legends.
  - **Speed:** a whole world takes 0.35–0.97 s; the routes' path searches take most of the time added.
- **#8, the format for generated worlds** ([ADR 0010](../adr/0010-format-for-generated-worlds.md), accepted Dec 9, 2026; generator 0.10.0).
  - **Principles from review:** the format may change as much as needed while it stays easy for an AI agent to edit, copy-pastable, and plain readable text; closeness to Zyxd is a preference only. Every new word goes into `zyxm-for-ai.md` and the tutorial.
  - **Snapshot gap:** option (a) was chosen, so a locked world's generated part stays in its snapshot file. Writing the named parts into the text can be a later issue.
  - **New in the format:**
    - a `world:` section of `key: value` lines: type, culture-set, cultures, states, provinces, towns, religions, size-variety, growth, temperature, rain, globe. Each may be `random`, and lock writes what each rolled;
    - `show:` in the frontmatter;
    - `generation: none`;
    - the types `state`, `province`, `culture` and `religion`, each an area in parts, separated by `|`;
    - settlement kinds `monastery`, `caravanserai` and `trading-post`, and attributes `port`, `state`, `religion`, `walls`, `citadel`, `temple`, `shanty` and `plaza`;
    - road kind `trail`;
    - marker `kind`, Azgaar's 34 types;
    - attributes may point at generated features by id.
  - **Gone:** the Unlock command and warning ZYXM040. On a locked or empty-started map, overrides are written and read without `at=`, and ZYXM032 is not given there.
  - **In the generator:** a random world reads its `world:` section (`world/settings.ts`), and states, provinces, cultures and religions are now their own features with ids from Azgaar's (`generated.state.3`), linked by id. Provinces, cultures and religions start hidden through `show:`'s default, not through `display=none` on each.
  - **Drawing:** realms are drawn as a tint and a dashed edge on every part, with the name once. Marker symbols by kind, state colours and borders are #9.
  - **Tests:**
    - the validator reads the new syntax and suggests fixes for typos;
    - every state, province, culture and religion is one feature, an area with its own name, and its links point at features on the map;
    - a state comes in parts;
    - `show:`, and `display=inline` on one province;
    - lock writes the resolved `world:` lines and keeps the written ones;
    - overrides on a locked map have no `at=`;
    - the guide's new complete example is valid.
- **#9, drawing generated worlds** (2026-12-09, generator 0.11.0). In both styles and in the SVG export:
  - **Colours** (`world/colors.ts`, adapted from Azgaar's colour utilities and colour choices):
    - states: Azgaar's six base colours, none shared with a neighbour, mixed when used again;
    - provinces: a shade of their state's colour;
    - cultures: his 12 pastels, then rainbow hues;
    - religions: from their culture's colour, mixed by kind;
    - assigned last, on their own random sequence, as `color=`.
  - **d3's rainbow and colour arithmetic** are written out as plain HSL and RGB maths of ours, so hues are close to Azgaar's, not equal.
  - **Realms:** a fill clipped to the land, with an edge in a darker shade: solid for states, cultures and religions, dotted for provinces. Hand-drawn regions keep their light tint and dashed edge.
  - **State names** follow a gentle curve along the state's long axis, tilted no more than 25°, in spaced letters sized to the state in map units, so they grow as you zoom in. `geometry/labelpath.ts` is ours: Azgaar casts rays from the state's pole of inaccessibility instead.
  - **Rivers:** a random world's rivers have widths in map units: twice Azgaar's half-width, scaled from his usual cell size (14.4) to ours. They grow with the zoom and are never thinner than half a pixel at the overview.
  - **Coasts and lake shores:** smoothed with two passes of corner cutting, as Azgaar draws coasts with a curve.
  - **Relief** (`world/relief.ts`, adapted from his relief generator): mountain, snowy-mountain and hill symbols by his three height rules, as `stamp` features. Two changes from Azgaar:
    - spacing and sizes are scaled to our map, at a density of 0.25 rather than his 0.4, since our symbols are bolder;
    - his biome pools of trees, grass and dunes are left out: up to about 190,000 icons on a world map, and our forests and biome colours show them.
  - **`show:`** has a new kind, `relief`.
  - **Routes:** trails, paths and sea routes are dashed; sea routes are drawn in the river colour.
  - **Markers:** a symbol per kind (Azgaar's emoji) in a disc; markers drawn by hand show their `icon`'s symbol. This changes the look of existing maps' markers: the two SVG snapshots were updated for it.
  - **Left for later:**
    - ice and icebergs: glaciers show as the Glacier biome;
    - Azgaar's biome trees;
    - labels avoiding each other;
    - colours toned for parchment.
- **#10, the two-step map view** (2026-12-09). Design and decisions: `design/two-step-panel.md`.
  - **Step 1** (a world, region or city map not locked yet): the map is for looking at; the toolbar is hidden and dragging pans. A panel at the top right shows the seed and what it rolled, the world options (Land, Peoples, Politics, More) for a random world, or districts, streets and wall gates for a city, the Show ticks, **New world**, **Lock and start editing…** and **Start with an empty map instead**. Every option is one line of the text (`world:`, `show:`, a `generate` count, the wall's `gates`), so Ctrl+Z undoes it and an AI can make the same change. The panel folds into a small tab.
  - **Locking asks first**, then the panel goes and the toolbar comes back; a small Locked badge at the bottom right opens the Show ticks as Layers.
  - **Found in testing, and fixed:** a new project still started with landmass lines, so every seed gave the same five islands, the world options never showed, and the States and Provinces ticks did nothing (that generator makes neither). Now a new project starts as a random world; a world with land of its own gets a **Use a random world instead** button; and the Show ticks offer only what the map can draw. Tutorial chapters 1 and 2 open with the random world and the panel; land of your own comes second.
  - Map size (low-priority #14) and amount of land are left out, as decided in review.
  - **Speed, found in Obsidian:** drawing a world of 800 towns spent about a second on its labels.
    - Labels outside the view are now made when they first come into view.
    - Each font is built once, with every letter the map uses.
    - Long outlines (a smoothed coast of 4,000 points) are thinned to about 400 for placing a name.
    - Overall: labels from 1.1 s to 0.5 s, the whole draw from 1.3 s to 0.75 s.
  - **Sharp names:** a state's name is drawn from a sharper font, and stops growing at 72 px on screen.
  - **Flaky check:** the tutorial check failed once on the coastline-handles step (`stillShifted`), as it read the file before the edit was written, and passed on the rerun.
  - **Tests in `tests/drawing.test.ts`:**
    - every realm has a colour, and neighbouring states differ;
    - a state's name path stays inside, reads left to right, tilts no more than 25°, and is sized within limits;
    - rivers widen downstream in map units;
    - relief stamps exist in sensible numbers;
    - the export clips realms, colours states, curves their names, dashes routes and has a symbol for every marker kind.
- **#12, sub-maps of generated worlds** (2026-12-12). [ADR 0011](../adr/0011-sub-maps-of-generated-worlds.md); option B chosen in review.
  - **Regions** of a random world are the world's part drawn again at finer detail, in the way of Azgaar's submap tool: the coast and lakes traced on 12,000 cells and bent by smooth noise (up to a third of a world cell), heights and biomes from the world's cells, and the world's rivers, towns, roads, markers, states, provinces, cultures and religions put back with the same ids and names. New: forests and hill and mountain icons. About 0.25 s in Node for a 3200 × 1800 region.
  - **The panel** for such a region says where it comes from; its button is **New details** (the seed changes only the bends of the coast, forests and hills); all the Show ticks apply.
  - **Cities** of a generated world's town take the roads that come in and the town (hidden) into their inherited section, and start from the town: intent, districts for its size, a harbour, citadel, temple, market or slums where it has them, a wall only if walled, a gate per road. The sub-map dialog suggests the town's name.
  - **A sub-map is made from a locked map:** the tool asks to lock first. The lock question now names the map's level ("Lock this region…").
  - **Decided while building** (in ADR 0011, open to review):
    - the region keeps no copy of the world in its text, and reads the world only while in step 1;
    - changes to the world after the region is locked do not reach it;
    - no villages or roads of the region's own (Azgaar's submap adds none);
    - ZYXM041 when a world region's parent is missing.
  - **Test maps:** a new generated Thettana (seed 7731, archipelago, high-fantasy, 12 states) with the region Galsia and the city Zyx (Orava renamed), made by `node tools/test-maps.ts`; world and region locked, Zyx left in step 1. The hand-drawn Thettana moved to `TestMaps/Handmade/` (tests, bench checks and the Book 1 notes follow it).
  - **Snapshots are large:** 2.4 MB for the world, 1.8 MB for the region. Decided in review: the generated test maps are for local testing only and stay out of git (`.gitignore`); the tests make them in memory, the bench checks on disk when missing. The hand-drawn `Handmade/` stays in git.
  - **Checks in Obsidian:** the tutorial check has a new step: the sub-map tool on the generated Thettana makes a region that opens drawn from it (states, 31 named towns, Zyx, the panel's New details), and passes (21 steps). The M4 and M5 checks had stopped since #10, as their tools do nothing on a map in step 1: they now lock the hand-drawn world (and, in M5, the city) first, and both run through.
  - **Tests** in `tests/region.test.ts`: towns in the same place and on land; realms, rivers, roads with their ids and names; the coast within half a world cell of the world's and finer; the seed moves bends, not towns; a new world region copies no outlines; Zyx's city file, its gates and its wall; no wall for an unwalled town.
- **#13, the tutorial for the new flow** (2026-12-12). Most of it came with #10 (chapters 1 and 2: the panel, New world, locking) and #12 (chapter 5: regions and cities of a generated world). Checked chapter by chapter against step 1 and step 2; what still described editing a map that is generated again was rewritten:
  - chapter 3: overrides on a locked map are by id (`edit generated.settlement.53(name="Hollow Ferry")`); `at=` is only in older maps; the note on painting a tenth of the map is gone;
  - chapter 4: what an AI's change does before locking (a random world follows `world:`, not `generate` lines) and after;
  - HOME: the intro, and the meanings of intent and override;
  - tools.md: the inspector's rows, Re-attach, the region panel (New details, all Show ticks);
  - chapter 1: the sample text has the new map's comment lines.
  - **In the plugin:** the inspector's note for generated things ("your changes are saved as overrides, short lines at the end of the text") and the Keep as hand-drawn tooltip no longer speak of generating again; the sub-map dialog says what a region or city of a generated world gets.
  - **Tutorial check:** 21 steps pass. Its region step now waits up to 30 s for the new file (it once read the world because the file came late).
  - **README** (2026-12-13, found in the release check for 0.1.0): rewritten for the new flow: the intro, "Generate first" and "Then lock it and edit", Getting started (panel, New world, lock, sub-map) with a link to the tutorial, and a random-world example with `world:` next to the land-of-your-own one. Both examples pass `zyxm check`.
- **#15, Obsidian's review of 0.1.0, fixed for 0.2.0** (2026-12-13). Obsidian's review bot ran its lint over the 0.1.0 release: one error and about 130 warnings and hints, in `src/` and `tools/`. All are fixed, with no change to what is generated or drawn. The same lint (`eslint-plugin-obsidianmd` 0.6.0, recommended config; how to run it in working-notes.md) now reports nothing over `src/` and `tools/`, including a few rules the bot did not list yet (styles in classes, `activeDocument`, popout-safe checks).
  - **Code:** type assertions the compiler does not need removed; JSON reads and new arrays typed; the markers table calls its functions through arrow functions instead of passing unbound methods; unused imports gone; `window.setTimeout` and `window.requestAnimationFrame`; canvases from `createEl`; files narrowed with `instanceof TFile`; the note picker's callback no longer `async`; the one `eslint-disable` says why.
  - **Styles:** a neighbour map's canvas (`zyx-maps-neighbour`) and the PNG export's off-screen host (`zyx-maps-export-host`) are classes in `styles.css`; only a fade's opacity is still set in code, as it changes each frame.
  - **Tools:** `zyxm check` and the old M3/M4 bench scripts write through `process.stdout.write`, not `console.log`.
  - **Version 0.2.0** in `manifest.json`, `package.json`, `package-lock.json` and `versions.json` (same `minAppVersion`, 1.7.2).
  - **Checks:** the build, and 187 tests pass. In Obsidian the M4 (sub-maps, fades, Ctrl+Z/Ctrl+Y), M5 (notes, renames, PNG and SVG export, embeds, journeys) and M6 (cities, styles, export) checks run through; one Ctrl+Y step failed once on timing and passed on two more runs. The M3 check stops at its first click: it never locks its map, so since #10 the click selects nothing (to fix as M4 and M5 were). The tutorial is unchanged: nothing a user sees changed.
- **#16, Obsidian's review of 0.2.0, fixed for 0.3.0** (2026-12-13). The review had recommendations and one CSS warning:
  - **Artifact attestations:** the release workflow attests `main.js`, `manifest.json` and `styles.css` with `actions/attest@v4` before it drafts the release (permissions `id-token`, `attestations`, `artifact-metadata`). To be seen working on the 0.3.0 tag: `gh attestation verify main.js -R kapilsharma/ZyxMaps`.
  - **CSS:** the map view's `padding: 0 !important` is now `padding: 0` on `.workspace-leaf-content .view-content.zyx-maps-view`, more specific than Obsidian's `.workspace-leaf-content .view-content`. Checked in Obsidian: the view's padding is 0 and the map fills the tab.
  - **Source:** `_x`, `_y` in `routes.ts` are holes in the destructuring.
  - **Behaviour** (vault enumeration, clipboard, dynamic code): explained in the README's notes for reviewers rather than changed. The plugin needs the file list to resolve links between maps, list projects, index backlinks and update embeds when a map is renamed; it writes the clipboard only on the user's copy commands and never reads it; every `new Function` in `main.js` is PixiJS's (shader value upload from fixed templates), none is the plugin's.
  - **Version 0.3.0** in `manifest.json`, `package.json`, `package-lock.json` and `versions.json`. Build, lint and 187 tests pass.

## Ideas for later

- Lines thinner when zoomed out (decided in review; it changes PRD Z1's "strokes scale with the map").
- Features carried across levels gain the detail of the closer level: a world river that becomes a wide river with a delta at city scale, roads that become streets with width, rounded mouths and junctions.
- Scale to 100+ child maps: keep the link index, the Ctrl outlines and the neighbour pool bounded, and add a many-maps stress check to the bench.
- Building a neighbour's geometry off the main thread (ADR 0001, decision 5).

## Results

### 6.1 City generator

Zoey Nyxx's city ([tests/city.test.ts](../../tests/city.test.ts), and in Obsidian through the M4 and M5 checks):

| What | Result |
| --- | --- |
| Time | 100–140 ms in Node for Zyx (the worker in Obsidian) |
| Districts | Old Town as drawn; The Docks on the south bank at the river mouth, by its hint; the market (Saltmarket, by its override) between the bridges; 5 generated inside the wall; slums and farmland outside |
| Wall | The author's `wall` filled in round both banks and the Old Town, 4 gates, broken only by the sea |
| Roads | 4 main roads from the centre through the gates; 80 streets, as asked, none in the sea or the river |
| In Obsidian | Generated in the worker (141 ms) and cached like a world; Old Town in step with it (no ZYXM036); the drill-down from Thettana through Zyx into Old Town and back, and every M5 step, still pass |

### 6.3 Docs for AI agents

The guide's own workflow, followed from the terminal on a new project (Saltreach, written for the trial, not kept). Two continents across a salt sea, a river, a port with a city map under it:

| Step | Result |
| --- | --- |
| Write the world from intent, names and hints only; `check` | No errors |
| `render` | Two continents, the Teeth on Kesh, the Long River from them to the coast, Brine at its mouth (rank 3: shown from zoom 3), villages, forests. "Salt Reach" was missing until named seas were placed; now between the continents |
| Write `cities/brine.zyxm` with `parent:` and `area:` only; `check` | Warning ZYXM036: run `zyxm refresh` |
| `refresh`, `check`, `render` | Section added (Kesh, Long River and a tributary, clipped and scaled by 40); no problems; districts, a wall with 3 gates and streets on both banks |

**The agent trial** (approved in review, 2026-12-08). The test:
- A separate agent got only the guide and the `zyxm` commands. It was barred from the code, the other docs and the test maps.
- It had a novelist's brief: a cold northern sea; the island Harrowmere with the river Ashwater from northern mountains to the capital Kelmouth at its mouth; the Gull Rocks to the east and the Southern Reach along the south; towns, fishing villages, pine forests; a city map of Kelmouth (a walled old town on the west bank, a harbour at the river mouth, a market, a temple quarter on a hill); and Wren's voyage from the Gull Rocks to Kelmouth.

**Result: passed.** In three rounds it wrote a world and a child city that check without errors, are in step after `refresh`, and match the brief. Its maps are in [m6-data/agent-trial/](m6-data/agent-trial/).

| What it ran into | Change |
| --- | --- |
| `submap(...)` inside a layer: ZYXM027, not explained in the guide | Guide: submap lines go at the top level (sections, child maps, problem table) |
| Places hidden at the overview, dots and all, at their default rank | Guide: what rank hides, the zoom of each rank, the default rank of each kind |
| No project file: does it work? | Guide: without one, links resolve from the map's folder |
| The example's city area is 640 km across | Guide: how big a child's area should be, and how its `scale:` follows; the example is flagged |
| "west bank", "hill" and a wall's hint did nothing | Generator: east and west bank hints. Guide: the full hint list, no relief on city maps (use a hill stamp), the wall's placement, unknown words are ignored |
| Which point of an area `at=` wants | Guide: any point inside; the middle is safest |
| `count=6` villages gave 40 settlements | Guide: counts add to the default capitals, cities and towns, and how to turn those off |
| Desert-sounding names on a cold northern sea | Guide: names follow each culture's homeland climate, from latitude down the map; intent does not steer them yet. **Open, for review:** a way to set a map's latitude or climate |
| Whether a named sea works on a hand-drawn world, and what changes need a `refresh` | Guide: both answered |

Also found:
- **Districts spread across the river:** a market hinted "east bank" had its middle on the west side. Districts now never grow across a river. Inner cells that no district then reaches become wards of their own: Zyx gains two, Umbridane Ward on the east bank and Lucellane Ward in the north.
- **The generator version** is now `zyx-gen 0.3.1`.
- **Old Town** is refreshed again. The M4 and M6 checks pass; the drill-down's worst frame is 117 ms, once, when a neighbour loads (see below).

### Many child maps

[tools/bench/many-maps.mjs](../../tools/bench/many-maps.mjs) checks the requirement that 100+ child maps never freeze. It adds 120 city maps under Thettana, created through the vault as the sub-map tool does. The data is in [m6-data/many-maps.json](m6-data/many-maps.json).

| Step | Result |
| --- | --- |
| 120 children created, and their submap lines added | 2.5 s; Obsidian sees all 120 |
| Thettana opens | 3.4 s, no problems |
| Ctrl | All 121 outlines |
| Wheel into six children across the map and back out | All six open and return. 3655 frames: median 16.7 ms, p95 17.0 ms, p99 17.6 ms. 3 frames over 100 ms (250 ms once, on the first child's first load). The renderer pool stays at 3; the JS heap 45 → 40 MB |

There is no freeze, and memory stays flat. The slow frames are neighbour loads, which were accepted in review during a switch. Each stress child has no land of its own, so the generator builds a whole map of city, more than a real one. Written from outside Obsidian all at once, 120 files were not all picked up by Obsidian's file watcher (a first version of the check). That is Obsidian's behaviour, not the plugin's.

### 6.2 Parchment style

### 6.2 Parchment style

[tools/bench/m6-check.mjs](../../tools/bench/m6-check.mjs) in Obsidian ([m6-data/](m6-data/m6-check.json)), and [tests/style.test.ts](../../tests/style.test.ts):

| Step | Result |
| --- | --- |
| `Thettana.zyxmaps` gets `"style": "parchment"` | The open Thettana redraws in parchment ([parchment-world.png](m6-data/parchment-world.png)) |
| Zyx says `style: atlas`, then `style: parchment` | Its own style wins over the project's, both ways ([parchment-city.png](m6-data/parchment-city.png)) |
| `style: parchmnet` | Warning ZYXM038 "did you mean `parchment`", drawn in atlas |
| PNG of Thettana, 2400 px | In parchment, from the project ([export-parchment.png](m6-data/export-parchment.png)) |
| SVG with Style: Atlas in the export dialog | In atlas, though the project says parchment |
| A note embedding Thettana | Drawn in parchment ([embed-parchment.png](m6-data/embed-parchment.png)) |
| Atlas | Unchanged: Thettana's SVG snapshot is the same |
