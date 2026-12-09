# Writing `.zyxm` maps: a guide for AI agents

This is the complete reference for `.zyxm` 0.1, the text format of Zyx Maps. It is written so that an AI agent, or a person, can write a valid map with nothing but this page and the `zyxm` command line. The [Zyx Maps](../README.md) plugin draws the map in Obsidian. It generates whatever the file leaves open, and it writes back any change made with its tools as ordinary lines of the same text.

Contents: [the workflow](#1-the-workflow) · [syntax](#2-syntax) · [frontmatter](#3-frontmatter) · [sections and layers](#4-sections-and-layers) · [geometry](#5-geometry) · [generation](#6-generation-leave-it-open) · [feature types](#7-feature-types) · [overrides](#8-overrides-changing-generated-features) · [child maps](#9-child-maps-regions-cities-districts) · [links and journeys](#10-links-to-notes-and-journeys) · [styles](#11-styles) · [problems](#12-problems) · [complete examples](#13-complete-examples) · [rules of thumb](#14-rules-of-thumb)

## 1. The workflow

1. Write the file: frontmatter, an `intent:` section, layers of features. Give coordinates only where you know them. Anything without coordinates is generated.
2. Check it: `node tools/zyxm.ts check map.zyxm` prints problems as `file:line:column: severity CODE: message`. Every message says what to write instead. Fix the errors; read the warnings. The exit code is 1 while there are errors. `--json` gives the problems as JSON.
3. Look at it: `node tools/zyxm.ts render map.zyxm -o map.svg` draws the map as the plugin shows it, generated content included (`--no-generate` for the file alone). `--style parchment` overrides the style; `--area "x y w h"` draws one area; `--all-ranks` shows every name.
4. Change the file and repeat. The same file and seed always give the same map, so you can refine a map line by line.
5. For a child map (a city in a world, say), `node tools/zyxm.ts refresh city.zyxm` copies the parent's coasts and rivers in its area into it.

The plugin reloads a file that changes on disk, so you can write to a map that is open in Obsidian.

## 2. Syntax

There is one rule:

```text
name is type(attribute=value, attribute=value)
```

- `zyx is settlement(kind=city)` reads "zyx is a settlement whose kind is city".
- **Names** are optional, lowercase identifiers (`a-z`, `0-9`, `_`, `-`), unique in the file. You need a name only to refer to the feature: `from=spine`, `on=aurelan`, `stops="aurel, zyx"`, or from an override.
- The **display name** is the `name="..."` attribute, any text: `aurel is settlement(name="Aurel")`.
- **Values:**
  - Text goes in double quotes: `name="King's Road"`.
  - Numbers are bare: `x=1205.8`.
  - Choices are bare words: `kind=city`.
  - `yes`/`no` for switches.
  - Links to Obsidian notes are `[[Note name]]`.
  - A name refers to a feature: `on=aurelan`.
- **Blocks:** a line ending in `:` takes a block, indented two spaces more. Indent with spaces, never tabs.
- **Comments:** `#` starts one, on its own line or after a statement.
- **Long lines:** a long attribute list may be split one attribute per line inside the parentheses.

## 3. Frontmatter

Every file starts with it:

```text
---
zyxm: 0.1
name: Thettana
level: world
seed: 48213
size: 4096 x 2048
scale: 1 unit = 10 km
---
```

| Key                                        | Required   | Value                                                                                                                                                               |
| ------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zyxm`                                     | yes        | Format version: `0.1`                                                                                                                                               |
| `name`                                     | yes        | The map's name                                                                                                                                                      |
| `level`                                    | yes        | `world`, `region`, `city` or `district`                                                                                                                             |
| `seed`                                     | yes        | Any whole number. The same seed and file always give the same map; change it for another map from the same text                                                     |
| `size`                                     | yes        | `width x height` in map units. A world is typically `4096 x 2048`, a city `2560 x 1600`. Every coordinate in the file is in these units, from `0,0` at the top left |
| `scale`                                    | no         | Free text, like `1 unit = 10 km`                                                                                                                                    |
| `parent`                                   | child maps | The parent map: `[[thettana]]` (see [child maps](#9-child-maps-regions-cities-districts))                                                                           |
| `area`                                     | child maps | This map's area on the parent, `"x y width height"` in the parent's units                                                                                           |
| `style`                                    | no         | `atlas` or `parchment` (see [styles](#11-styles))                                                                                                                   |
| `generation`                               | no         | `locked`: the generated part comes from the snapshot file next to the map, `<map>.locked.json`, not from the generator (see [locked maps](#locked-maps))            |
| `description`, `author`, `license`, `tags` | no         | Free text                                                                                                                                                           |

## 4. Sections and layers

After the frontmatter, the body holds sections, layers and statements at the top level.

```text
intent:
  "A large crescent continent in the north, its open side facing east."
  "An archipelago along the equator."

terrain is layer():
  aurelan is landmass(name="Aurelan", shape=crescent, size=huge, region=north)
  generate forest(count=12)

story is layer(locked=yes):
  wreck is marker(icon=skull, x=2580, y=690, text="Wreck of the Morrow")

overrides:
  edit generated.settlement.12(at="1702,655", name="Saltby")
```

| Section            | Holds                                                                                                                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `intent:`          | What the map should be, one quoted line each. The generator reads words in it: `archipelago`/`islands`/`isles` (without `continent`) gives an island world; `pangea`/`supercontinent`/`one continent` gives one landmass. Everything else is for people and for you: say what the map is for. |
| `name is layer():` | A group of features. Layers keep a map readable: terrain, water, political, labels, story. `locked=yes` makes the plugin's tools leave the layer alone.                                                                                                                                       |
| `overrides:`       | Changes to generated or inherited features: `edit` and `delete`. See [overrides](#8-overrides-changing-generated-features).                                                                                                                                                                   |
| `inherited(...)`   | Outlines copied from the parent map; a child map gets it from the plugin. Never edit it by hand. See [child maps](#9-child-maps-regions-cities-districts).                                                                                                                                    |
| `generated:`       | Generated features the author chose to keep as drawn (the plugin writes it).                                                                                                                                                                                                                  |

`submap(...)` lines must be at the top level, never inside a layer. Features can also stand outside any layer, at the top level. A layer with nothing in it is written without its colon: `story is layer(locked=yes)`. With a colon, it must have a block.

## 5. Geometry

Each type has one kind of geometry (see the [types](#7-feature-types)):

- **A point:** `x=` and `y=`, as in `harrow is settlement(kind=town, x=1216.4, y=858.3)`.
- **A line or an area:** a block of points under the feature, `x,y` pairs separated by spaces, on one or more lines:

  ```text
  silverrun is river(name="Silverrun", from=spine, to=inner_sea):
    1240,380 1236,450 1228,520 1214,610
  ```

  `points="1240,380 1236,450"` as an attribute works too, but not both at once.
- **Lines** need 2 points or more and run in order: a river from its source to its mouth.
- **Areas** need 3 points or more. They are closed polygons: do not repeat the first point at the end.
- **Points outside the map** (beyond `size`) get a warning. A coastline may run along the map's edge: put its points on `0` or on the width or height.
- **No coordinates** at all, for any type: the generator places the feature. See the next section.

## 6. Generation: leave it open

Zyx Maps fills in what the file does not pin down. It does this from the seed, the intent and the hints, and always gives the same result for the same file. Three ways to ask for it:

1. **A named feature without coordinates.** The generator places it and keeps your name and attributes:
   - `inner_sea is sea(name="Inner Sea", hint="inside the crescent")`
   - `vell_port is settlement(kind=port, near=cape_vell)` (no `name=`: a name is generated)
   - A sea named this way gets an area of open water, so its name shows there, also on a world drawn by hand. Its hint is read for names of other features: two of them ("between harrowmere and the_reach") put it between them; one ("inside aurelan", or a shape, "inside the crescent") puts it at that feature's middle. Otherwise `region=` decides, else the open water farthest from land. `size=` sets how far it reaches.
2. **`generate type(count=N, ...)` lines.** They add N unnamed features of that type, with the other attributes as a guide: `generate settlement(count=30, kind=village)`, `generate river(count=40)`, `generate forest(count=8)`, `generate landmass(count=2, size=small)`. On city maps: `generate district(count=5)`, `generate road(kind=street, count=80)`.
3. **Nothing at all.** The generator gives a world a default set of settlements, rivers and forests where you asked for none of that type.

**Land.** A world or region map without a parent that asks for no land of its own (no `landmass` line, named or drawn, and no `generate landmass`) is a **random world**: the seed picks one of fourteen world types, with these odds out of 100: high island 19, archipelago 18, continents 16, low island 9, old world 8, shattered 7, mediterranean 5, pangea 5, volcano 3, peninsula 3, fractious 3, isthmus 2, atoll 1, taklamakan 1. Its land may reach the map edge. Another seed can give another kind of world. A random world also gets Azgaar's lakes, climate (the map's place on the globe, its temperatures and rain), rivers (all that the water makes, widening downstream; `generate river(count=...)` does not limit them) and biomes. A map that names or draws land gets only the land it asks for. (These world types are adapted from Azgaar's Fantasy Map Generator, ADR 0009. A `world:` section to choose the type is coming.)

`count=` adds to these defaults; it does not replace them. `generate settlement(count=6, kind=village)` gives 6 villages. The capitals (one per culture), cities and towns still come with them, because the line does not mention those kinds. To control them, add lines for those kinds too, such as `generate settlement(count=0, kind=town)`. For rivers and forests, `count=` is the most to generate.

**Names** in a random world (a map that asks for no land of its own) come from the name list of the culture whose land they are on, one of 79: real places of many countries, invented tongues, and Zyx Maps' own six. The cultures and their lists are chosen from the seed, and a feature's `culture` is the culture's name, such as `Angshire`. A random world also gets Azgaar's towns, states and provinces. Towns: about 200–900, each with a `kind` (capital, city, town, port, fort, village, hamlet) and a `population`; `generate settlement(...)` lines do not change them yet, and a settlement the file names is placed by its hints as before. States are `region` features (kind `empire`, `kingdom`, `duchy` or `realm`) named after their capital or culture, one feature for each part over the sea. Provinces are `region` features of kind `province` with `display=none`: hidden until an override sets `display=inline`. Roads are Azgaar's: `road` features of kind `road` (main roads between capitals), `path` (trails between towns) and `sea-route`, with names; a `road(from=..., to=...)` the file names is still laid between its towns. Markers are `marker` features with a name, an `icon` and the legend in `text`, such as an inn, a ruin or a sea monster. Religions are generated (a state may be a theocracy) but are not map features yet. On other maps, names come from the sound of the culture whose land they are on: `aurelic`, `northern`, `steppe`, `isles`, `desert` or `sylvan`. Each culture's sound is chosen by the climate of its homeland. The climate follows the latitude down the map: cold at the top and bottom edges, hot in the middle. A map whose land is all in the middle therefore gets hot-country names, whatever the intent says; intent words do not change the climate yet. To be sure of a name, give it with `name="..."`.

What each level generates:

| Level | Generated |
| --- | --- |
| `world`, `region` | Terrain and relief, coasts, rivers, lakes, forests, settlements with a capital per culture, roads, names in each culture's sounds. A world drawn entirely by hand (its drawn land covers 8 % of the map or more, and no `landmass` is asked for without points) keeps exactly its land. A region generates inside the land it inherits. |
| `city` | Districts, a wall with gates, main roads through the gates, streets, inside the land and around the rivers it inherits. |
| `district` | Nothing yet: draw it, on top of what it inherits from its city. |

Attributes the generator reads:
- **Landmasses:** `shape` (round, long, crescent, ragged, archipelago, peninsula, island), `size` (tiny … huge) and `region` (north, far-south, equator, center…: where on the map). No two come out exactly the same size, and each lies at its own angle. `round` (the default) and `island` are a stretched core with lobes and a bay or two; `ragged`, more lobes and bays; `long`, a chain; `peninsula`, broad at one end and narrowing to a point; `crescent`, an arc; `archipelago`, a cluster of islets. `generate landmass` without `size=` mixes sizes (mostly small, some tiny, a few medium); give `size=` to make them all one size.
- **Mountain ranges:** `on=` a landmass, and `height`.
- **Forests:** `on=` and `kind`.
- **Rivers:** `from=` (a mountain range or another feature) and `to=` (a sea).
- **Settlements:** `kind`, and the placement attributes `on=`, `near=`, `place` (river-mouth, coast, lake-shore, crossroads, valley, hill, pass, island, plain, river-bank) and `region`. With `place=lake-shore` and `on=` a landmass you named without points, the generator digs a lake on that land for it to stand by.
- **Roads:** `from=` and `to=` (settlement names).
- **City districts:** `kind`, and a `hint` in words: north bank, south bank, east bank, west bank, river mouth, harbour, coast, between the bridges, centre, edge. Other words are ignored without a warning. Districts never spread across a river; cells inside the wall that no district reaches become wards of their own, so a city may have a few more districts than `count=` asks for. A city map has no relief: for a hill, draw the district and put a `stamp(symbol=hill)` on it.
- **City walls:** `gates`. The generator places the wall around the city's middle and around every district you drew; its `hint` is not read. To decide where it runs, draw it: a line that may stay open where it meets a river or the coast.

`hint="..."` is free text on any feature. Where the generator does not read it, it is still a note for whoever reads the file.

Generated features get ids such as `generated.settlement.12`. They are not written into the file: they are made again each time from the seed. To change one, use an override.

### Locked maps

`generation: locked` in the frontmatter fixes the generated part of a map. It is read from a snapshot file next to the map (`world.zyxm` → `world.locked.json`), which the plugin writes when the user runs **Lock generated map**. Never write or edit that file yourself. On a locked map:
- changing the seed, intent or `generate` lines changes nothing that was generated; a `generate` line or a named place without points added after locking is not generated (warning ZYXM040);
- everything else works: features with points of their own, overrides (rename, move, delete, `shift=`), labels, notes;
- if the snapshot file is missing, the map is generated from its text (warning ZYXM039).

To change a locked map, edit it like a hand-drawn one: add features with points, and use overrides for what was generated. Remove the `generation:` line only if the user asks to unlock it.

## 7. Feature types

Every feature type also takes these attributes:

| Attribute | Value |
| --- | --- |
| `name` | "Display name" |
| `note` | `[[Note]]`: the Obsidian note about this feature |
| `hint` | "Free text" for the generator and for readers |
| `rank` | 1–5: how important. Rank 1–2 show on the whole map; rank 3 from 3× zoom, 4 from 6×, 5 from 12×. Rank hides the whole point feature (its dot and its name), not only the name; lines and areas always show, and only their names wait. Defaults: settlement capital 1, city 2, port and town 3, fort and village 4, hamlet 5; marker 2; label 1; sea 1; district 2; river, road, forest and mountain range 3. Give `rank=1` or `rank=2` to every place the story needs on the whole map |
| `min-zoom` | number: show from this zoom on, instead of by rank |
| `tags` | "Free text" |
| `display` | `none` (hidden) or `inline` |
| `color` | "#rrggbb" (regions) |
| `points` | "x,y x,y …": instead of a block of points |

A `label` takes its text first, before the attributes: `label("Inner Sea", x=1510, y=590, size=20)`. `along=` a line's name bends the label along it; `for=` ties it to a feature.

A `route` also takes `stops`: a quoted, comma-separated list of names of settlements and markers on the map.

Stamps use built-in symbols: `mountain`, `snowy-mountain`, `hill`, `volcano`, `tree`, `pine`, `palm`, `reeds`. `set=` names a folder of your own SVG symbols in the project's `stamps/` folder.

#### landmass

A continent or island. Geometry: area (3+ points).

| Attribute | Value |
| --- | --- |
| `size` | `tiny`, `small`, `medium`, `large`, `huge` |
| `shape` | `round`, `long`, `crescent`, `ragged`, `archipelago`, `peninsula`, `island` |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |
| `shift` | `"dx,dy"` in map units, like `shift="300,-120"`: moves the land after generation, with its relief and everything generated on it (rivers, forests, ranges, settlements, roads, lakes). Features you placed with your own coordinates are not shifted: move them yourself. On a generated landmass, put it in its override: `edit generated.landmass.2(at="2263,1595", shift="300,-120")`. It does not change what is generated, so the rest of the map stays exactly as it is. |

#### sea

Open water or a lake. Geometry: area (3+ points).

| Attribute | Value |
| --- | --- |
| `kind` | `ocean`, `sea`, `bay`, `gulf`, `strait`, `lake` |
| `size` | `tiny`, `small`, `medium`, `large`, `huge` |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |

#### river

A river, drawn from source to mouth. Geometry: line (2+ points).

| Attribute | Value |
| --- | --- |
| `from` | a name |
| `to` | a name |
| `width` | number |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |

#### mountain-range

A mountain range along a line. Geometry: line (2+ points).

| Attribute | Value |
| --- | --- |
| `on` | a name |
| `height` | `low`, `medium`, `high`, `towering` |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |

#### forest

A forest area. Geometry: area (3+ points).

| Attribute | Value |
| --- | --- |
| `on` | a name |
| `kind` | `broadleaf`, `conifer`, `jungle`, `mixed`, `dead` |
| `size` | `tiny`, `small`, `medium`, `large`, `huge` |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |

#### settlement

A city, town or village. Geometry: point (x=, y=).

| Attribute | Value |
| --- | --- |
| `kind` | `capital`, `city`, `town`, `village`, `hamlet`, `fort`, `port` |
| `x` | number |
| `y` | number |
| `on` | a name |
| `near` | a name |
| `place` | `river-bank`, `river-mouth`, `coast`, `valley`, `hill`, `crossroads`, `island`, `plain`, `pass`, `lake-shore` |
| `region` | `north`, `south`, `east`, `west`, `center`, `northeast`, `northwest`, `southeast`, `southwest`, `equator`, `far-north`, `far-south` |
| `population` | whole number ≥ 0 |
| `culture` | "text" |
| `submap` | [[link]] |

#### road

A road, path, street or sea route. Geometry: line (2+ points).

| Attribute | Value |
| --- | --- |
| `from` | a name |
| `to` | a name |
| `kind` | `highway`, `road`, `path`, `sea-route`, `street`, `alley` |

#### label

A text label; the text comes first: label("Inner Sea", x=10, y=20). Geometry: none.

| Attribute | Value |
| --- | --- |
| `x` | number |
| `y` | number |
| `along` | a name |
| `for` | a name |
| `size` | number |

#### marker

A point of interest. Geometry: point (x=, y=).

| Attribute | Value |
| --- | --- |
| `x` | number |
| `y` | number |
| `icon` | `pin`, `star`, `flag`, `skull`, `chest`, `camp`, `ruin`, `tower` |
| `text` | "text" |

#### district

A city district. Geometry: area (3+ points). Only on city and district maps.

| Attribute | Value |
| --- | --- |
| `kind` | `market`, `harbour`, `noble`, `slums`, `temple`, `craft`, `residential`, `castle`, `farmland` |
| `on` | a name |

#### wall

A city wall. Geometry: line (2+ points). Only on city and district maps.

| Attribute | Value |
| --- | --- |
| `gates` | whole number ≥ 0 |

#### building

A single building. Geometry: area (3+ points). Only on city and district maps.

| Attribute | Value |
| --- | --- |
| `kind` | `house`, `inn`, `temple`, `shop`, `tower`, `palace`, `warehouse` |
| `x` | number |
| `y` | number |

#### region

A named region such as a kingdom or province; color="#rrggbb" sets its tint. Geometry: area (3+ points).

| Attribute | Value |
| --- | --- |
| `kind` | `empire`, `kingdom`, `realm`, `duchy`, `province`, `county`, `territory`, `wilds` |
| `on` | a name |

#### border

A border line. Geometry: line (2+ points).

| Attribute | Value |
| --- | --- |
| `kind` | `national`, `regional`, `disputed` |

#### stamp

Map symbols at one or more points: stamp(symbol=mountain, size=24) with a block of points; set= names a folder of SVG symbols under stamps/. Geometry: points (1+).

| Attribute | Value |
| --- | --- |
| `symbol` | word |
| `set` | word |
| `size` | number |

#### route

A journey; its stops are marker or settlement names in `stops`. Geometry: line (2+ points).

| Attribute | Value |
| --- | --- |
| `who` | "text" |
| `part` | whole number ≥ 1 |
| `stops` | "text" |

#### submap

A linked child map: submap(map=[[City]], area="x y w h"). Geometry: none.

| Attribute | Value |
| --- | --- |
| `map` | [[link]] |
| `area` | "x y w h" |
| `level` | `world`, `region`, `city`, `district` |

#### layer

A group of features: terrain is layer():. Geometry: none.

| Attribute | Value |
| --- | --- |
| `locked` | bool |
| `display` | `none`, `inline` |

## 8. Overrides: changing generated features

You cannot edit a generated feature in place, because it is not in the file. Write an override in the `overrides:` section:

```text
overrides:
  edit generated.settlement.12(at="1702,655", name="Saltby", rank=2)
  edit generated.forest.3(at="1200,400"):
    1180,380 1260,370 1270,430 1190,450
  delete generated.river.7(at="2210,930 2290,1010 2350,1120")
```

- `edit id(...)` sets attributes. With a block of points, it also replaces the feature's geometry.
- `delete id(at=...)` removes it.
- **Moving land:** `edit generated.landmass.N(at=..., shift="dx,dy")` moves an island and what is on it (see [landmass](#landmass)). Overrides of features on that land keep `at=` where the generator put them, before the shift.
- **`at=` is required.** It says where the feature was when you edited it: `"x,y"` for a point, any point inside an area (its middle is safest: the mean of its points), or `"x,y x,y x,y"` (start, middle and end) for a line. When the map is generated again, perhaps with other ids, the override goes to the feature of that type at that place, within 2 % of the map's size. The id only breaks ties.
- An override whose feature is gone is kept, never dropped, and reported as warning ZYXM033. Point it at another feature or delete it.
- Features you wrote yourself are not overridden: change their lines directly. `edit name(...)` also works on your own named features that have no points yet, like `edit market(name="Saltmarket")`.

To get the ids and positions, render the map: in the SVG each feature has `data-id="generated.settlement.12"`, and its points are in the element.

## 9. Child maps: regions, cities, districts

A map can have child maps for parts of it: world → region → city → district. The plugin's sub-map tool makes them. If you write one by hand:

1. In the parent, a line `submap(map=[[cities/zyx]], area="1179 602 64 40", level=city)`, at the **top level** of the file, not inside a layer (ZYXM027 otherwise). The area is `x y width height` in the parent's units. A settlement can also say `submap=[[cities/zyx]]`.
2. In the child's frontmatter, `parent: [[thettana]]` and `area: "1179 602 64 40"` (the same area).
3. The child's `size` has the area's aspect ratio. The longer side is usually 2048–2560.
   - Size the area to what the child shows: a region a few hundred km across, a city 5–20 km, a district 1–3 km.
   - The child's `scale:` follows from the parent's: parent km per unit × area width ÷ child width. For example, a 16 × 10 area of a world at `1 unit = 1 km`, drawn 2560 wide, is `1 unit = 6.25 m`.
   - The Zyx example below has too large an area (64 units of a 10 km world, about 640 km). It comes from a test map; do not copy its numbers.
4. Leave out `inherited(...)`, then run `node tools/zyxm.ts refresh child.zyxm`. It writes the section from the parent as the plugin shows it, generated content included: the parent's land, water and rivers, and from a city its districts, walls and streets. They are clipped to the area, scaled, and stay read-only in the child. Until then, `check` warns (ZYXM036). In Obsidian, the same warning has a Refresh button. When the parent's land, water or rivers change inside the area, `refresh` again; for a city parent, so do its districts, walls and streets. Other changes to the parent (names elsewhere, ranks, settlements, overrides) do not need a refresh, and `refresh` says "already in step".

Map links (`parent:`, `submap(map=…)`, `inherited(from=…)`) are paths inside the project folder, with or without `.zyxm`. A bare name works when it is unique in the project. A project is a folder with a `<name>.zyxmaps` file. The plugin manages that file; do not write it by hand. Without one, links resolve from the folder of the map itself, which is enough for maps kept in one folder. With one (the plugin's *New map project* command), they resolve from the project folder, so children can live in subfolders such as `cities/`.

Coordinates in a child are its own: `0,0` is the top left of the child map, not of the parent.

## 10. Links to notes, and journeys

`note=[[Chapter 3]]` links any feature to an Obsidian note anywhere in the vault. The note's backlinks then list the map, and clicking the feature in the plugin opens the note.

A journey is a `route` through named places, numbered in order:

```text
journeys is layer():
  zoey_leaves is route(who="Zoey", stops="aurel, harrow, zyx", part=1):
    1205.8,335.8 1216.4,858.3 1211.5,622.1
```

- `stops` are names of settlements and markers on this map.
- `who` names the traveller.
- `part=` orders a journey that continues on other maps: part 1 on the world, part 2 in the city, and so on.
- The route is drawn dashed, and each stop gets a numbered badge (1, 2, 3…) in the order of `stops`.
- The points are the way taken. Give at least the stops' own positions.

## 11. Styles

`style: parchment` in the frontmatter draws the map on old paper in sepia inks; `style: atlas` is the default, in colour. Without `style:`, the map uses its project's default. The style never changes what is generated.

## 12. Problems

`zyxm check` and the plugin report the same problems. Errors make the file unusable until fixed. Warnings are drawn anyway.

| Code | Meaning |
| --- | --- |
| ZYXM001–005 | Frontmatter: unreadable line, missing key, bad value, unknown key, newer format version |
| ZYXM010–012 | Syntax: bad attribute name, a tab in the indentation, a text value missing its closing `"` |
| ZYXM020 | Unknown section or feature type (with "did you mean") |
| ZYXM021 | Unknown attribute for this type (with the allowed ones) |
| ZYXM022 | Bad value: not one of the choices, not a number, a bad `at=` |
| ZYXM023 | A stamp without a symbol, or `inherited` without `from=` |
| ZYXM024 | A name used twice |
| ZYXM025 | An override names something that is not a feature |
| ZYXM026 | Bad points: not `x,y`, too few for the type, or a list for a point type |
| ZYXM027 | Something in the wrong place: a `submap(...)` line inside a layer, an `edit` outside `overrides:`, a city type on a world map, a quoted line outside `intent:` |
| ZYXM028 | A point outside the map (warning) |
| ZYXM030 | A child map without both `parent:` and `area:` |
| ZYXM031 | `count=` not a whole number |
| ZYXM032 | An override without `at=` (warning) |
| ZYXM033 | An override that matches no generated feature (warning) |
| ZYXM034 | A map link to no map, to two maps, or outside the project |
| ZYXM035 | Not a built-in stamp symbol |
| ZYXM036 | The inherited outlines are out of date (in Obsidian: Refresh) |
| ZYXM037 | A journey stop that is not a place on the map |
| ZYXM038 | Unknown style |
| ZYXM039 | A locked map whose snapshot file is missing: it is generated from its text (warning) |
| ZYXM040 | On a locked map, a `generate` line or a place without points added after locking: not generated (warning) |

## 13. Complete examples

A world from words alone: every feature is placed by the generator.

```text
---
zyxm: 0.1
name: Intent world
level: world
seed: 90210
size: 4096 x 2048
scale: 1 unit = 10 km
---

intent:
  "A large crescent continent in the north, its open side facing east."
  "An archipelago along the equator."
  "A long cold landmass in the far south."

terrain is layer():
  aurelan is landmass(name="Aurelan", shape=crescent, size=large, region=north)
  embers is landmass(name="Ember Isles", shape=archipelago, size=medium, region=equator)
  varn is landmass(name="Varn", shape=long, size=large, region=far-south)
  generate landmass(count=2, size=small)
  spine is mountain-range(name="The Spine", on=aurelan, height=high)
  inner_sea is sea(name="Inner Sea", kind=sea, hint="inside the crescent")
  deepwood is forest(name="Deepwood", on=aurelan, kind=conifer)
  generate forest(count=8)

water is layer():
  silverrun is river(name="Silverrun", from=spine, to=inner_sea)
  generate river(count=40)

political is layer():
  zyx is settlement(name="Zyx", kind=city, on=silverrun, place=river-mouth)
  haven is settlement(kind=port, place=coast, near=embers)
  harrow is settlement(name="Harrow", kind=town, on=aurelan, place=lake-shore)
  kings_road is road(name="King's Road", from=zyx, to=harrow, kind=highway)
  generate settlement(count=30, kind=village)
```

A city, a child of a world. The `inherited` section is written by the plugin; it is shown here so you know what it looks like.

```text
---
zyxm: 0.1
name: Zyx
level: city
seed: 7731
size: 2560 x 1600
scale: 1 unit = 0.25 km
parent: [[thettana]]
area: "1179 602 64 40"
---

intent:
  "A walled river-mouth city that grew on both banks of the Silverrun."

inherited(from=[[thettana]], area="1179 602 64 40", scale=40, parent-hash="82125cd8b2ee74f8"):
  aurelan is landmass(name="Aurelan"):
    0,0 1363.7,0 1316,396 1300,832 1332,1268 1407.2,1600 0,1600
  silverrun is river(name="Silverrun"):
    402.1,0 992,640 1300,804

districts is layer():
  old_town is district(name="Old Town", kind=noble, hint="north bank, inside the oldest wall"):
    700,80 1240,80 1215,520 1060,600 900,520 760,300
  docks is district(name="The Docks", kind=harbour, hint="south bank, at the river mouth")
  market is district(kind=market, hint="between the two bridges")
  generate district(count=5)

streets is layer():
  wall is wall(gates=4)
  generate road(kind=street, count=80)

story is layer(locked=yes):
  inn is building(name="The Gilded Eel", kind=inn, x=1050, y=330, note=[[The Gilded Eel]])
```

The repository's test maps (`ZyxMapsDocs/TestMaps/`, copied for the tests to `tests/fixtures/TestMaps/`) are complete, checked examples of every level.

## 14. Rules of thumb

- Start with frontmatter, intent and a few named features without points; check; render; then pin down what matters with coordinates.
- Name what a story refers to (`zyx`, `kings_road`), and give it `name="..."`; leave the rest to `generate`.
- Keep coordinates inside `size`, and areas as simple polygons that do not cross themselves.
- Never edit `inherited(...)` or a `.zyxmaps` project file. Change the parent map instead, then `zyxm refresh` the child.
- To change generated content, write overrides with `at=`. Do not copy generated features into the file unless you mean to keep them fixed.
- Run `zyxm check` after every change. A file with no errors always opens in the plugin.
