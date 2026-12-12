# How a map is generated

What Zyx Maps does between the text of a map and the picture on screen, step by step, and where each step is in the code. For the reasons behind it, see [ADR 0005](adr/0005-generation-pipeline.md). For what each attribute asks of the generator, see [the .zyxm reference, section 6](zyxm-for-ai.md#6-generation-leave-it-open).

## The idea

A map's text says what the map must have: land you drew, places you named, and `generate` lines that ask for more. The generator makes everything else, working around what you wrote and never changing it.

- **Deterministic:** the same text and seed always give the same map. Another seed gives another map from the same text.
- **No AI at runtime:** the generator reads the lines, not the meaning of your sentences. Of the intent, it reads only a few words: *archipelago*, *islands*, *isles*, *one continent*, *pangea*, *supercontinent*. An AI assistant can turn sentences into lines (tutorial, chapter 4).
- **Your changes come last:** renames, moves and deletions of generated things are applied on top of the result (overrides, [ADR 0006](adr/0006-overrides.md)).

## 1. Read the file

The text is parsed, checked, and turned into a list of features: what you drew (with points), what you named without points (the generator places these), and the `generate` lines.

| What                                       | Where                                                |
| ------------------------------------------ | ---------------------------------------------------- |
| Parse the text                             | [parser.ts](../src/engine/format/parser.ts)          |
| Check it: types, attributes, problem codes | [validator.ts](../src/engine/format/validator.ts)    |
| Build the list of features                 | `buildModel` in [map.ts](../src/engine/model/map.ts) |

## 2. World and region maps

`generate()` in [pipeline.ts](../src/engine/generate/pipeline.ts) runs these steps in order.

**A random world** (a map that asks for no land of its own) takes steps 1 to 7 from code adapted from Azgaar's Fantasy Map Generator (ADR 0009), run by `generateWorld` in [world/index.ts](../src/engine/generate/world/index.ts) in Azgaar's order:

- **land:** the grid and a world type (steps 1 and 2 below);
- **seas, lakes and coasts:** every cell is marked as ocean, lake or island, with its distance from the coast; deep hollows become lakes, and lakes next to the sea break through to it → [world/features.ts](../src/engine/generate/world/features.ts), [world/grid.ts](../src/engine/generate/world/grid.ts), [world/lakes.ts](../src/engine/generate/world/lakes.ts);
- **the globe:** where the map sits on the planet (the whole globe, or a part of it at some latitude), and a climate for it: how warm the equator and the poles are, and how wet → [world/climate.ts](../src/engine/generate/world/climate.ts);
- **temperature** by latitude and height, and **rain** carried by the winds from the map's sides, falling on coasts and windward slopes → world/climate.ts;
- **a finer network for the land:** deep ocean cells are dropped and coastal cells split, so coasts and rivers are traced in more detail → [world/pack.ts](../src/engine/generate/world/pack.ts), [world/voronoi.ts](../src/engine/generate/world/voronoi.ts);
- **rivers:** hollows are filled so all water drains, rain gathers downhill, lakes overflow through outlets, rivers merge and cut their beds, and each widens from source to mouth along a meandering course → [world/rivers.ts](../src/engine/generate/world/rivers.ts), [world/path.ts](../src/engine/generate/world/path.ts);
- **biomes** from temperature and moisture, Azgaar's thirteen: from hot desert to glacier and wetland → [world/biomes.ts](../src/engine/generate/world/biomes.ts);
- **people:** how well each cell suits people (biome, rivers, coasts and harbours, height) and how many live there → [world/population.ts](../src/engine/generate/world/population.ts);
- **cultures:** about 12, from a culture set chosen by the seed (all-world, European, oriental, English, antique, high fantasy, dark fantasy or random). Each culture settles where its homeland suits it (warm or cold, coast, hills, a biome), gets a type from that spot (naval, highland, river, lake, nomadic, hunting or generic) and spreads over land at a cost that depends on its type. Land nobody settles (glaciers, deserts) is wildland → [world/cultures.ts](../src/engine/generate/world/cultures.ts), [world/culture-sets.ts](../src/engine/generate/world/culture-sets.ts);
- **names:** each culture speaks one of 79 name lists: 73 of Azgaar's (real places of many countries, and invented tongues) and Zyx Maps' own six. A name is made by a chain that learns which syllables follow which in its list. Cultures without a set name are called after their land (Keflan, Skarian). Rivers are named in the tongue of the culture at their mouth, lakes in that of their shore, islands in that of their land → [world/names.ts](../src/engine/generate/world/names.ts), [world/corpora.ts](../src/engine/generate/world/corpora.ts), [world/toponyms.ts](../src/engine/generate/world/toponyms.ts), data in [world/name-bases.ts](../src/engine/generate/world/name-bases.ts) (written by `tools/name-bases.mjs`), and more names for Zyx Maps' own six lists in [world/own-bases.ts](../src/engine/generate/world/own-bases.ts);
- **towns:** a capital for each state on the best land, far apart; then towns, Azgaar's number for the land (several hundred), spaced by score; ports where a harbour or a navigable river reaches water that other ports share. Later each town gets its population, walls, citadel, temple or shanty town, and a group: capital, city (the biggest tenth), fort, monastery, village, hamlet or town. Capitals get short names → [world/burgs.ts](../src/engine/generate/world/burgs.ts);
- **states:** one around each capital, about 18, growing over land at a cost that depends on culture, biome, height, rivers and the state's character (naval, nomadic, highland…), until their reach runs out. Each is named after its capital or its culture with a land ending (Preia, Wiangia), and gets a form by its size: duchy to empire, republic, union; some cultures have their own (khanate, shogunate, caliphate) → [world/states.ts](../src/engine/generate/world/states.ts);
- **provinces:** the biggest towns of each state head provinces (about a fifth of the towns), which grow within the state; land left over becomes wild territories, islands and colonies ("New …") → [world/provinces.ts](../src/engine/generate/world/provinces.ts);
- **roads:** main roads join the capitals of each island, trails join all its towns, and sea routes join the ports on each sea, each along the cheapest way (Urquhart edges of the towns, then a least-cost path; existing roads cost half, so roads share their way). Sea routes keep to coasts and follow navigable rivers; frozen seas are closed. A busy crossroad raises a town's population; routes get names such as "Shefract road" → [world/routes.ts](../src/engine/generate/world/routes.ts);
- **development:** how advanced the people of each place are, from their culture, way of life, land, rivers and harbours; a state whose capital is still pre-Bronze Age is a tribe, chiefdom or horde → [world/development.ts](../src/engine/generate/world/development.ts);
- **religions:** a folk religion for each culture (or each ancestry, so all the elves share one), about six organized religions and cults founded in big towns, and heresies on their edges. Each has a form (animism, polytheism, monotheism, dark cult…), a deity ("Dorn, The Emerald Elk") and a name; organized ones spread along roads, within their culture or state or everywhere. A state ruled by a state religion becomes a theocracy → [world/religions.ts](../src/engine/generate/world/religions.ts);
- **markers:** points of interest picked by terrain, people, roads and religion: volcanoes, hot springs, bridges, inns, lighthouses, waterfalls, battlefields, dungeons, monsters, sacred mountains and groves, brigands, pirates, statues, ruins, libraries, circuses, fairs, caves, necropolises, and in fantasy worlds portals and rifts. Each has a name and a short legend → [world/markers.ts](../src/engine/generate/world/markers.ts), word lists in [world/marker-data.ts](../src/engine/generate/world/marker-data.ts);
- **colours:** states take one of six base colours none of their neighbours has (a colour used again is mixed a little), provinces a shade of their state's, cultures distinct pastels, religions their culture's, mixed by kind → [world/colors.ts](../src/engine/generate/world/colors.ts);
- **relief:** mountain and hill symbols on high land, a few to a cell, larger the higher it is → [world/relief.ts](../src/engine/generate/world/relief.ts).

The adapter also smooths the coasts and lake shores into curves, and gives rivers their widths in map units.

[world/adapter.ts](../src/engine/generate/world/adapter.ts) then hands the result to steps 9 to 11 in our own form: the finer network as our cell graph, island and lake outlines as landmass and lake features with their names, the rivers with their widths and names, the biomes, and the cultures. Step 9 places only the settlements the file names; Azgaar's towns are added with them, and his states, provinces, cultures and religions become features of their own (ADR 0010), each one area in parts, linked by id (a town's `state=generated.state.3`). The map's `world:` section sets the options before the rolls ([world/settings.ts](../src/engine/generate/world/settings.ts)); `show:` chooses which kinds are drawn, after generation (`withGenerated`). Step 10 lays only the roads the file names; Azgaar's roads, trails, sea routes and markers are added with them. Step 11 names the rest (forests and the like) in the tongue of the culture whose land they are on.

Any other map takes the steps below.

1. **The grid.** The map is cut into about 10,000 irregular cells (a Voronoi diagram of jittered points, row by row). Every later step works on these cells. → [graph.ts](../src/engine/generate/graph.ts); for a random world, Azgaar's grid → [world/grid.ts](../src/engine/generate/world/grid.ts), [world/lattice.ts](../src/engine/generate/world/lattice.ts)
2. **Height.** Each cell gets a height.
   - **A random world** (a map that asks for no land of its own): the seed picks one of Azgaar's fourteen world types (volcano, high island, low island, continents, archipelago, atoll, mediterranean, peninsula, pangea, isthmus, shattered, taklamakan, old world, fractious), weighted as Azgaar does. Each type is a short script of steps: hills, pits, mountain ranges, troughs, straits, masks, smoothing. Land may reach the map edge. Adapted from Azgaar's Fantasy Map Generator (ADR 0009). → [world/index.ts](../src/engine/generate/world/index.ts) (`worldTypeFor`, `worldHeights`), [world/heightmap.ts](../src/engine/generate/world/heightmap.ts), [world/templates.ts](../src/engine/generate/world/templates.ts)
   - Otherwise, a starting pattern is chosen from the intent words: continents, an archipelago, or one continent.
   - Each landmass you asked for is raised as a group of hills at its `region`, with its `size` and `shape`: a stretched core at a random angle with lobes around it and a bay or two cut in, unless the shape says otherwise (a chain, an arc, a cluster). Its size varies a little, and `generate landmass` without a size mixes sizes. Where two of them meet, or join through the starting pattern's land, a strait is cut, so each keeps its own outline.
   - Land you drew is kept exactly as drawn. A world drawn mostly by hand gets no land of its own.
   → [heightmap.ts](../src/engine/generate/heightmap.ts), and `generateTerrain` in pipeline.ts
3. **Coasts and lakes.** Cells above sea level become the land's outlines. Water enclosed by land becomes a lake. → [coast.ts](../src/engine/generate/coast.ts)
4. **Mountain ranges** you asked for (`mountain-range(on=...)`) are raised as ridges along their land, kept inland.
5. **Climate.** Temperature follows the latitude: cold at the top and bottom of the map, hot in the middle. Rain comes from the winds and falls on the mountains' windward side. → [climate.ts](../src/engine/generate/climate.ts)
6. **Rivers** flow downhill from wet high ground to the sea, growing as they gather water. Rivers you drew are carved in first, so generated ones join them. A town asked for on a lake shore (`place=lake-shore`) on land you named gets a basin dug in that land's lowlands first, so there is a lake to stand by. A river named without points takes the best matching generated one. → [rivers.ts](../src/engine/generate/rivers.ts)
7. **Biomes and forests.** Each cell gets a biome (taiga, grassland, desert and so on) from its temperature, rain and height. Connected forest cells become forests. Forests you drew are kept and set the biome under them. → [biomes.ts](../src/engine/generate/biomes.ts)
8. **Cultures.** Each region of land gets a culture, chosen by the climate of its homeland: *aurelic*, *northern*, *steppe*, *isles*, *desert* or *sylvan*. → [cultures.ts](../src/engine/generate/cultures.ts)
9. **Settlements.** Your named places go first, where their hints say (`on=`, `near=`, `place=river-mouth`, `region=`). The rest go on the best cells (by rivers, coasts and flat ground), spaced apart, with a capital for each culture. → [settlements.ts](../src/engine/generate/settlements.ts)
10. **Roads** join the settlements by the cheapest way over land. Slopes, river crossings, forests and wetland cost more; ground that already has a road is cheap, so roads merge into networks. Roads you named with `from=` and `to=` are then laid the same way. → [roads.ts](../src/engine/generate/roads.ts)
11. **Names.** Everything you did not name gets a name made up in the sound of the culture whose land it is on. → [names.ts](../src/engine/generate/names.ts)

The result also keeps the height and biome of every land cell, for the relief shading.

## 2b. Regions of a generated world

A region map of a random world ([ADR 0011](adr/0011-sub-maps-of-generated-worlds.md)) is not generated from scratch. It is the world's part, drawn again at finer detail, in the way of Azgaar's submap tool. `generateRegion()` in [region.ts](../src/engine/generate/region.ts); the numbered comments match these steps.

0. **What it takes from the world** is gathered first, on the main thread, from the world as shown (its snapshot, with your edits): the land cells near the area, and its land, lakes, rivers, towns, roads, markers and realms, scaled to the region. → `parentPart()` in [parent-part.ts](../src/engine/generate/parent-part.ts), called from [MapService.ts](../src/plugin/MapService.ts)
1. **Land and water:** a finer grid of 12,000 cells. A cell is land where the world's land is, looked up through smooth noise, so the coast and lake shores bend at the finer scale, by up to about a third of a world cell. Towns stay on land.
2. **Heights** from the world's nearby cells, weighted by distance, with a little detail; **biomes** from the nearest world cell.
3. **Outlines** of the land and lakes, smoothed, each named after the world's land or lake it comes from.
4. **The world's rivers, roads, towns and markers**, as they are, with the same ids, names and facts.
5. **States, provinces, cultures, religions** (and regions you drew): each land cell belongs to the one at its centre on the world; the borders are traced again on the finer cells, so they meet the new coast.
6. **Forests** where the biomes grow trees, named in the speech of their culture.
7. **Hills and mountains:** Azgaar's relief rules on the finer cells, with snow where the world has snowy peaks.
8. **Land cells** for the shading.

The seed changes only steps 1, 2, 6 and 7. The region's cache key includes a hash of what it took from the world, so an edit to the world there draws it again; once locked, it keeps its own snapshot.

## 3. City maps

`generateCity()` in [city.ts](../src/engine/generate/city.ts) works inside the coast and rivers the city inherits from its parent map. The numbered comments in that file match these steps.

A city of a generated world's town also inherits the roads that come in and the town itself, hidden (ADR 0011): its middle is the town, its gates face the roads, and it has a wall only if the town is walled. Its starting lines (districts for its size, a harbour, citadel, temple, market or slums where it has them) are written when the sub-map is made → `cityStarter` in [submap.ts](../src/engine/submap.ts).

1. **The centre:** at the town it inherits if it has one; else on the river crossing if there is one, toward the districts you drew; else on land, a little away from water.
2. **Cells:** small inside the wall's radius, larger outside. They are cut to the land and kept off the rivers.
3. **Districts:**
   - those you drew keep their shape;
   - those you named without points are placed by their hint (north bank, river mouth, harbour, between the bridges, centre, edge);
   - `generate district(count=N)` adds more (market, temple, craft, residential, noble), which spread out and grow a ring of cells at a time;
   - a district never crosses a river; inner cells no district reaches become wards of their own;
   - outside the wall come slums near it and farmland beyond.
4. **The wall:** around the inner cells, with gates, broken where it meets the sea.
5. **Streets:** main roads from the centre out through the gates, and streets along the edges between cells.
6. **Outlines and names** for the districts.

District maps are not generated yet: they show what they inherit, and you draw the rest.

## 4. Your changes on top

`withGenerated()` in [pipeline.ts](../src/engine/generate/pipeline.ts) merges the generated result with the file.

1. Places you named without points get their generated position and shape.
2. **Overrides** are applied. Each one finds its generated feature by where it was (`at=`), not by its id, because ids change when the map is generated again. An override whose feature is gone is kept and reported. → `matchOverride` in pipeline.ts, `applyEdit` in [map.ts](../src/engine/model/map.ts)
3. **Moved land** (`shift="dx,dy"` on a landmass) is applied last. The land, its relief and everything generated on it move together. → [shift.ts](../src/engine/generate/shift.ts)

## 5. Running, caching and locking

- **In the background:** generation runs in a worker, so Obsidian does not freeze. [run.ts](../src/worker/run.ts) sends city maps to `generateCity`, regions of a generated world to `generateRegion`, and the rest to `generate`.
- **Cache:** each result is saved in the project's hidden `.zyxmaps-cache` folder, under a key made of the text and the generator version. A map opens at once the next time. Changes that do not affect generation reuse the saved result: overrides, stamps, layer headers, `shift=`. → `generationText` in [result.ts](../src/engine/generate/result.ts), and [MapService.ts](../src/plugin/MapService.ts)
- **Locked maps** do not generate at all: they read the snapshot saved next to them, `<map>.locked.json` ([ADR 0008](adr/0008-locked-maps.md)). → [lock.ts](../src/engine/lock.ts)
- **Generator version:** `GENERATOR_VERSION` in pipeline.ts. A change to what the generator makes must raise it, so that old saved results are not reused. Unlocked maps then change; locked maps do not.

## 6. Drawing

The merged map is drawn by [pixi.ts](../src/renderer/pixi.ts) in the editor, and by [svg.ts](../src/engine/export/svg.ts) for export, embeds in notes, and the command-line tool. Colours, line widths and the relief shading come from the style, atlas or parchment: [style.ts](../src/engine/style.ts).

## Trying it outside Obsidian

```sh
node tools/zyxm.ts render path/to/map.zyxm -o map.svg   # generates, then draws, as the plugin does
```

Tests that pin the behaviour down: [generate.test.ts](../tests/generate.test.ts) (worlds), [region.test.ts](../tests/region.test.ts) (regions and cities of a generated world), [city.test.ts](../tests/city.test.ts) (cities), [shift.test.ts](../tests/shift.test.ts) (moved land), [lock.test.ts](../tests/lock.test.ts) (locked maps).
