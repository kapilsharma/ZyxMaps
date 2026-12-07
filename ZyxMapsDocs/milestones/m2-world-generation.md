# M2: World generation

Status: done, waiting for the owner's manual check in Obsidian · Dec 7, 2026

Goal (PRD): generate Thettana from a seed and written intent: terrain, rivers, climate, settlements, roads (G1, G2, G3, G6, G7), deterministic, in seconds, off the main thread.

Rules from the ADRs:
- The pipeline is ordered pure steps `(state, constraints, random) → state`, each with its own sub-seed (ADR 0005).
- The data model is a Voronoi cell graph built with Delaunator. Renderers and files only see features (ADR 0005).
- Hand-drawn and named features are fixed inputs. Generated content is not stored in the file, only rebuilt and cached (ADR 0002).
- Azgaar's generator is a guide only; nothing is embedded (ADR 0005).
- Targets: world regeneration under 5 s, opening with a warm cache under 1 s (ADR 0002).

## Slices

| # | Slice | Contents | Status |
| --- | --- | --- | --- |
| 2.1 | Foundation | Seeded random with sub-seeds per step; value noise; cell graph (jittered points, Delaunator, Voronoi cells, neighbours); pipeline runner with progress and timings; determinism and speed tests | Done |
| 2.2 | Terrain | Heightmap steps in a small template language (hill, pit, range, trough, smooth, mask, add), after Azgaar's idea, written fresh; intent constraints for landmasses without geometry (`region`, `size`, `shape`, including crescents); hand-drawn land and lakes as fixed masks; hand-drawn ranges raise ridges; coastlines and lakes extracted as generated features; relief shading in the view and in SVG | Done |
| 2.3 | Climate and water | Temperature (latitude, height); precipitation (prevailing winds, rain shadow); rivers by flow accumulation with depression filling; lakes; named rivers (`from`/`to`) honoured; ranges asked for by name; tapered rivers | Done |
| 2.4 | Biomes | Biome matrix by temperature and moisture; forests from biomes; hand-drawn forests kept; forests asked for by name | Done |
| 2.5 | Cultures and names | A few cultures with their own sound (G6); our own name corpora; Markov name generator; names for every unnamed feature; overrides of generated features | Done |
| 2.6 | Settlements and roads | Placement by score (water, coast, fertility, spacing); named settlements first, at their hints (`place`, `on`, `near`, `region`); roads by least-cost paths (G2); named roads | Done |
| 2.7 | Integration | Web Worker; cache in `.zyxmaps-cache/` keyed by content hash and generator version; overrides with `at=` matching and orphan warnings; regenerate and new-seed commands; progress in the view. Deferred: level-of-detail bands for generated geometry, and a `generated(...)` section written into the file (see below) | Done |

## Test maps

- **Thettana** (all land drawn by hand): generation fills elevation, rivers, biomes, settlements and roads inside the drawn coasts.
- **A map with intent only** (`ZyxMapsDocs/TestMaps/Intent/`): no coordinates at all, only intent and features with hints. Generation makes the land itself.

## Decisions made during M2

- **Heights** run from 0 to 100, with sea level at 20 (as in Azgaar's generator, so its templates' numbers make sense to people who know it).
- **Cell count** defaults to 10,000 for world maps. A frontmatter key to change it comes in 2.7 if needed.
- **Generated IDs** are kind-prefixed and numbered in a deterministic order (`generated.landmass.1`), as ADR 0006 asks.
- **Requested landmasses stay separate.** Each one is built on its own height layer. Where two meet, the weaker side drops below sea level, so `aurelan` and `embers` never fuse into one landmass.
- **Hill size is a radius**, given in percent of the map width: the height falls to half of sea level at that distance. A fixed falloff per cell made a single hill cover half of a 10,000-cell map.
- **A crescent's size is its radius**, and the whole arc is kept inside the map near its region.
- **Hand-drawn ranges are raised once along their whole line.** Raising each segment separately stacked the spreads into a band of maximum height.
- **Relief is drawn blurred:** land cells coloured by height, rendered once into a blurred texture (Pixi) or under a Gaussian blur (SVG), and clipped to the coastlines. Sharp cell facets looked like a mosaic when zoomed in.
- **Latitude:** world maps span 75° N (top) to 75° S (bottom) for now. Temperature is 28 °C at the equator, about 12 °C at 50° and −8 °C at 75°, minus 6.5 °C per km of height. Heights 20–100 map to 0–6,000 m.
- **Winds and rain:** easterly trade winds below 30°, westerlies from 30° to 60°, polar easterlies above. Air takes up moisture over sea (more when warm) and drops more rain where it is forced uphill, which leaves rain shadows behind ranges. A latitude belt makes the equator wet and the land around 30° dry.
- **Rivers:** depressions are filled with a priority flood, so every land cell drains. Depressions at least 1.5 deep and 3 cells big become lakes. A cell carries a river when it gathers the rain of about 7 average land cells. Rivers are traced from the highest sources first, so main stems come before tributaries, and are smoothed. `generate river(count=N)` keeps the N largest.
- **Rivers taper** (D2): narrow at the source, wide at the mouth, with width from the flow. They are drawn as filled shapes in both renderers. Hand-drawn rivers taper from 0.4 to their `width=` (default 1.2).
- **Hand-drawn rivers are carved in:** the cells under them are lowered, so generated rivers flow into them and stop there instead of running alongside.
- **A range asked for by name** (`spine is mountain-range(on=aurelan)`) runs between the two most distant inland cells of its landmass, by the cheapest path that keeps away from the coast. It is raised once and never creates new land.
- **A river asked for by name** (`river(from=spine, to=inner_sea)`) takes the generated river whose source is nearest `from` and whose mouth is nearest `to`, preferring larger rivers.
- **Biomes** (14 kinds): glacier below −10 °C; alpine above height 72 where it is cold; tundra below 0 °C. Otherwise a temperature band (cold under 8 °C, temperate under 19 °C, hot above) and a moisture band (dry, semi-dry, moist, wet) pick steppe or desert, grassland or savanna, forest, or rainforest. Moisture is rain plus a bonus near rivers and lakes. Low wet ground beside lakes is wetland. Single-cell specks take their neighbours' biome. The table is our own; the temperature × moisture idea follows Azgaar's generator.
- **Map colour** is the biome colour, darker with height, with snow above 82. It replaces the plain relief tint, in the same blurred texture.
- **Forests:** connected forest-biome cells of at least 12 cells become `forest` features (`generated.forest.N`, with `kind` conifer, broadleaf or jungle). `generate forest(count=N)` keeps at most the N largest. They keep off cells that touch water, leaving a shore strip: coastal cells reach past a drawn coastline, and forests spilled into the sea. Forests are drawn as a darker green wash (40 %) over the biome colour.
- **Hand-drawn forests** are kept, and the cells under them take their `kind` (conifer is taiga, broadleaf and mixed are temperate forest, jungle is rainforest). Generated forests never overlap them.
- **A forest asked for by name** (`deepwood is forest(on=aurelan, kind=conifer)`) takes the largest forest of that kind on that landmass.
- **Six culture sounds** (Aurelic, Northern, Steppe, Isles, Desert, Sylvan), each learned by an order-2 Markov chain from a corpus of about 30 invented names. Nothing is copied from Azgaar's name bases or from lists of real places. Generated names are 4–11 letters, with no triple letters, never a corpus name and never repeating another name on the map.
- **Cultures** spread over the land from seed cells, about one per 400 land cells (2 to 8). Landmasses without a culture yet are favoured as seeds. Crossing water, steep ground and biome changes cost more. A culture's sound fits its homeland's climate: cold is Northern, hot and dry is Desert, small hot islands are Isles, dry is Steppe, temperate forest is Sylvan, and the rest Aurelic. Two homelands that would sound the same get different sounds.
- **Names by feature type,** in English patterns around the generated word: lakes "Lake X" or "X Mere", forests "X Wood" or "the X Woods", ranges "X Mountains", rivers "the X" or "X River", small islands "X Isle" or "Isle of X". Every feature the file leaves unnamed is named, authored or generated, except settlements (slice 2.6) and city-level types.
- **Generated names stay editable** (G6): `edit generated.forest.1(name="Old Wood")` and `delete generated.river.2` now apply after generation. Re-matching by `at=` when the map changes is slice 2.7.
- **Real words by chance.** A Markov chain can produce a real word or place name ("Altai", "Khan", "Bella" appeared in samples). Authors can rename any of them with an override. A blocklist of real words is left for later, if it bothers people.
- **Settlement score** per land cell: biome fertility, fresh water (river flow), river cells, coast, lake shore and river mouths (+1, for harbours), minus high and steep ground. Land never scores 0, so a hint can always win over a poor score.
- **Named settlements without coordinates are placed first,** at the best cell that meets all their hints: `on=` (a landmass, river, road or range), `near=` (within 5 cells), `place=` (river-bank, river-mouth, coast, lake-shore, island, hill, valley, plain, pass) and `region=`. Hints are dropped from the last one back until a cell fits.
- **The rest:** each `generate settlement(kind=..., count=...)` line adds that many of its kind. For kinds no line mentions, a default hierarchy is generated: a capital per culture (unless the file places one), one city per 300 land cells and one town per 150. Places keep a distance by kind (capital 9 cells, city 6, town 4, village 2.5).
- **Settlements are named** in their culture's sound, like everything else.
- **Roads** are least-cost paths over land. Height above 40, glaciers, wetland, rainforest, forest and river crossings cost more; cells that already carry a road cost a third, so roads merge into networks. On each landmass the most important place starts the network, and every other place connects to the nearest place or road already in it. Capitals and cities get highways, towns roads, villages paths (villages only within 14 cost units). Roads get one smoothing pass, since more cut coastal corners into the sea.
- **Named roads without points** (`kings_road is road(from=zyx, to=harrow)`) take the least-cost path between their two settlements. They are not built when the two are on different landmasses: sea routes are not part of this slice.
- **Small islands rank lower:** a landmass the file does not name gets rank 3 if tiny and 2 if small, so a cluster of islet names does not crowd the overview. Landmasses named in the file stay rank 1.
- **Generation runs in a Web Worker,** bundled separately and inlined into `main.js` as text, so the plugin stays three files. If a worker cannot start or dies, generation falls back to the main thread. The view draws the hand-made features at once and adds the generated content when it arrives, with progress ("Generating · rivers (6/11)"). Results for text that has changed in the meantime are dropped.
- **Cache** (ADR 0002, 0007): `<project>/.zyxmaps-cache/<map>.<key>.json`, where the key hashes the file text and the generator version. One file per map is kept. Up to 8 results are also kept in memory, shared by all open views. The cache is never needed for correctness: deleting it only means generating again.
- **Overrides of generated features** (ADR 0006): with `at="x,y"`, the nearest generated feature of the same type within 2 % of the map is chosen, and the id only breaks a tie. Without `at=`, the id alone is used. An override that matches nothing is kept and shown as a warning, `ZYXM033`, with its line.
- **Commands:** *Regenerate map* (forgets the cached result) and *New seed for this map* (changes the `seed:` line, one line of the file).
- **Label fonts:** one bitmap font per style and colour (normal, bold, italic, sea italic), installed at a single base size; labels scale it with `fontSize`. Only the characters the map uses are rendered, and a font is rebuilt when new characters appear. Before, every label size installed its own full font, and once settlements, rivers and forests had names this took 4.4 s on the main thread.
- **Not done in 2.7, on purpose:**
  - **Level-of-detail bands** for generated geometry: generated outlines are still small, and pan/zoom holds a 17 ms p95 without them. They come with larger maps or sub-maps (M4).
  - **A `generated(...)` section written into the file:** overrides already carry their id and `at=`, and rewriting the author's file on every regeneration would go against "the text is yours" (ADR 0002). The `generated(...)` syntax stays valid for files that list generated features by hand.
- **Land outside the drawn coasts.** On a map whose land is drawn by hand, the generator adds no land outside it, unless the file asks for more: a landmass without points, or `generate landmass(...)`. Generated land keeps at least two cells away from drawn land, so the two never merge.

## Results

From `node tools/bench/m2-check.mjs` (sandboxed Obsidian, reference laptop) and `npm test`. Report: [m2-data/m2-check.json](m2-data/m2-check.json).

| Check | Result |
| --- | --- |
| Intent world: generation in the view | 93–181 ms for 10,000 cells (terrain, climate, 40 rivers, lakes); 3 requested landmasses, the Spine and Silverrun filled; 2 extra islands ([overview](m2-data/intent-overview.png), [zoomed in](m2-data/intent-zoomed.png)) |
| Thettana: generation in the view | 70–127 ms; drawn coasts and rivers unchanged; relief follows the Spine; 11 generated rivers, some joining the drawn Silverrun ([overview](m2-data/thettana-overview.png)) |
| Biomes | Thettana: taiga 27 %, tundra 21 %, cold steppe 10 %, temperate forest 9 %, grassland 8 %, and smaller shares of the rest. Varn (far south) is over 80 % cold biomes, matching the intent "cold, empty tundra in the far south". Biomes add 15–20 ms. ([intent world](m2-data/intent-overview.png), [Thettana](m2-data/thettana-overview.png)) |
| Forests | Thettana: generated forests within `generate forest(count=12)`, none overlapping hand-drawn Greywood, which became taiga as `kind=conifer` says. Intent world: Deepwood found a conifer forest on Aurelan |
| Cultures and names | Intent world: 5 cultures (northern, sylvan, steppe, aurelic, desert); Thettana: 4. Every unnamed landmass, lake, river, forest and range is named; no generated name repeats. Names add 60–95 ms. ([named overview](m2-data/intent-overview.png), [zoomed in](m2-data/intent-zoomed.png)) |
| Settlements and roads | Intent world: 56 settlements (5 capitals, 7 cities, 13 towns, 30 villages, 1 port); 51 roads (9 highways, 12 roads, 30 paths). Zyx at the Silverrun's mouth, Harrow on a lake shore, King's Road between them. Thettana: its 4 hand-placed places kept, 60 villages from its `generate` line, default capitals, cities and towns for the other cultures; the unnamed port near Cape Vell placed and named. Settlements add 50–110 ms, roads 3–20 ms ([Thettana](m2-data/thettana-overview.png), [intent world zoomed in](m2-data/intent-zoomed.png)) |
| Climate on Thettana's land | Temperature 5th–95th percentile −6 to 21 °C (median 6); precipitation median 0.26, up to 2.7 on windward slopes |
| Generation off the main thread | Both maps generate in the worker. From opening the file until the generated content is drawn: intent world 0.8–1.1 s, Thettana 0.4–0.5 s. The longest main-thread task is 0.3–0.46 s (merging and building the drawing, mostly labels), down from 4.6 s before the font change |
| Opening again | From the memory cache: about 0.32 s until drawn. After reloading the window, from the disk cache: 0.18–0.31 s (target under 1 s) |
| Pan and zoom with everything generated (569 frames) | p95 16.9–17.0 ms, max 18.9 ms, no frame over 33 ms in three runs of both maps. The occasional 100–233 ms drop seen in slices 2.3 to 2.6 is gone; it was most likely the many oversized font textures |
| Commands | *New seed* changed the `seed:` line and regenerated in the worker; *Regenerate map* regenerated; one cache file remained |
| Determinism | Same file twice: identical heights and outlines; seed + 1: different |
| Crescent "open side facing east" | Test passes: land on the west side, water on the east |
| Engine tests | 51 pass, incl. cache round trip and keys, overrides re-attaching by `at=` and orphans reported, the worker's progress and result; incl. settlements on land and apart, named settlements at their hints, the named road joining its two places, roads on land; incl. every unnamed feature named in its culture's letters, cultures cover all land, overrides of generated features; incl. rivers run downhill and end in water, tapered widths, requested range, river and forest, climate gradients, biome rules |

Open points, to tune in later slices:
- **Building the drawing** still takes 0.3–0.46 s on the main thread after generation, mostly creating label objects. It could be spread over several frames.
- **Labels overlap** where places are dense (for example Bjolm under the Cape Vell label). Label collision is a Should for a later milestone.
- **No sea routes yet:** settlements on islands are not connected.
- Many generated rivers are short, coast to nearby hills, because the land is narrow. Rivers start where flow crosses the threshold, so the upper courses are not drawn; extending sources upstream would look better.
- In the intent world, the equatorial archipelago overlaps the crescent's southern arm, so some of its islands are absorbed. Requested regions should repel each other.
- Generated landmasses have no names yet (slice 2.5).
