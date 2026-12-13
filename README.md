# Zyx Maps

An Obsidian plugin for fantasy maps, from a whole world down to a city district, stored as readable text in your vault.

Choose the kind of world you want (continents, an archipelago, one great landmass…), how many states and which peoples, and Zyx Maps generates it, with world generation adapted from Azgaar's Fantasy Map Generator. Not happy with it? Press **New world** for another. When you like it, lock it: from then on it never changes by itself, and you can change anything by hand: coasts, rivers, roads, forests, names. Zoom into a region or a city and keep going, down to a single district. Each map is a `.zyxm` text file in your vault: you can read it, diff it in Git, and have an AI agent write it.

This project is **AI-generated and human-guided**: the code and docs are written by Claude (Anthropic) under the direction of the author, who sets the goals, reviews the decisions and accepts each step. The whole journey is public in [`ZyxMapsDocs/`](ZyxMapsDocs/): the [product requirements](ZyxMapsDocs/prd.md), the [spike and its measurements](ZyxMapsDocs/spike/findings.md), the [architecture decisions](ZyxMapsDocs/adr/) and the [milestones](ZyxMapsDocs/milestones/).

## What it does

**Generate first**
- Worlds: fourteen kinds of land, with relief, rivers, lakes, climate and forests; states, provinces, cultures, religions, towns, roads, sea routes and markers; names in the sounds of each culture.
- A generation panel at the top right of the map: set the world type, the peoples and the politics, or leave them to the seed. **New world** rolls another; the options you fixed stay.
- Or write the land you want yourself, by name (`landmass(name="Eldmoor", region=west)`), and the generator fills in rivers, forests and towns around it.
- Regions of a world are drawn from it at finer detail, with its towns, roads and borders. Cities get districts, a wall with gates, main roads and streets, around the coast and rivers of the world they are in.
- The same text and seed always give the same map.

**Then lock it and edit**
- **Lock and start editing**: what was generated is saved next to the map and never changes again. The toolbar appears.
- Tools for rivers, roads, walls, borders, labels, a land/water/forest/region brush, map symbols (stamps) and journeys.
- An inspector for any feature. Move a whole island, and everything on it comes along.
- Every edit becomes plain text in the file. A change to something generated is a short line at the end, such as `edit generated.settlement.53(name="Hollow Ferry")`.

**Zoom through levels**
- Mark an area as a sub-map (region, city or district) and zoom into it.
- The child map fades in where it belongs, and a breadcrumb takes you back up.
- A child keeps its parent's coasts and rivers, and says when the parent has changed.

**Obsidian links**
- Link any feature to a note: click to open it, hover to preview it.
- A note's backlinks list the maps that link to it.
- Renaming notes or maps keeps the links working.

**Embeds**
- Show a map, or an area of it, in any note:

  ````markdown
  ```zyxmap
  map: [[thettana]]
  area: 1150 560 140 100
  height: 320
  ```
  ````

**Journeys**
- Draw a character's route through named places. The stops are numbered.
- One panel follows the journey across the world and its cities.

**Styles and export**
- Atlas (colour) or parchment (sepia ink on old paper), per map or per project.
- Export the whole map or the area in view as SVG, or as PNG up to 16384 px wide.

Desktop only. No network access and no telemetry: everything stays in your vault.

## Getting started

1. Install the plugin. Until it is listed in Obsidian's community plugins, copy `main.js`, `manifest.json` and `styles.css` from a [release](../../releases) into `<vault>/.obsidian/plugins/zyx-maps/`, then enable it in Settings → Community plugins.
2. Run the command **Zyx Maps: New map project**. It creates a folder with a project file and a world map, generated from a random seed.
3. In the generation panel at the top right, choose the kind of world, its peoples and its politics, or leave them random. Press **New world** until you like what you see.
4. Press **Lock and start editing**. The toolbar appears: rename, draw, paint and delete.
5. Press **M** (the sub-map tool), drag an area around a town, and zoom into its region or city.

The [tutorial](ZyxMapsDocs/tutorial/HOME.md) walks through all of it, one step at a time.

A random world, as text. Any setting left out, or written as `random`, comes from the seed:

```text
---
zyxm: 0.1
name: Thettana
level: world
seed: 48213
size: 4096 x 2048
---

intent:
  "An island realm of feuding sea-kingdoms."

world:
  type: archipelago
  culture-set: high-fantasy
  states: 12
  religions: 5
```

A world with land of its own, named and placed by you, the rest generated around it:

```text
---
zyxm: 0.1
name: Thettana
level: world
seed: 48213
size: 4096 x 2048
---

intent:
  "A large crescent continent in the north, its open side facing east."

terrain is layer():
  aurelan is landmass(name="Aurelan", shape=crescent, size=huge, region=north, note=[[Aurelan]])
  spine is mountain-range(name="The Spine", on=aurelan, height=high)
  inner_sea is sea(name="Inner Sea", hint="inside the crescent")

political is layer():
  zyx is settlement(name="Zyx", kind=city, place=river-mouth, note=[[Zyx (city)]])
  generate settlement(count=40, kind=village)
```

The format is described in full in [ZyxMapsDocs/zyxm-for-ai.md](ZyxMapsDocs/zyxm-for-ai.md). Test maps (a hand-drawn world, a city and a district) are in [ZyxMapsDocs/TestMaps/](ZyxMapsDocs/TestMaps/).

## For AI agents and scripts

Give your agent [ZyxMapsDocs/zyxm-for-ai.md](ZyxMapsDocs/zyxm-for-ai.md). With it and these commands it can write maps without Obsidian:

```sh
node tools/zyxm.ts check maps/world.zyxm                 # problems as file:line:column: severity code: message
node tools/zyxm.ts render maps/world.zyxm -o world.svg   # as the plugin shows it, generated content included
node tools/zyxm.ts refresh maps/cities/port.zyxm         # a child map: copy its parent's coasts and rivers in
```

`check` exits with 1 when there are errors, so an agent can loop until its map is valid. Every problem says what to write instead. The plugin reloads a map when a file changes on disk. Requires Node 22.18 or later, which runs the TypeScript directly.

## Notes for reviewers

- **Desktop only** (`isDesktopOnly`). Generation runs in a Web Worker, and drawing uses WebGL through PixiJS.
- **No network, no telemetry.**
- **Vault enumeration** (`vault.getFiles`, `getMarkdownFiles`): file paths only, to resolve `[[map]]` links between maps (a city's parent, a world's sub-maps, embeds) the way Obsidian resolves links, to list a project's maps and journeys, to index the `.zyxm` maps for backlinks, and to offer notes in the Link a note dialog. The plugin reads its own files (`.zyxm` maps, `.zyxmaps` project files, a locked map's snapshot); other notes only when a map is moved or renamed, to update the `zyxmap` blocks that embed it (Obsidian does not update links inside code blocks), and those that contain such a block are changed.
- **Clipboard:** written only, never read, and only when the user asks: the commands "Copy problems of this map" and "Copy map for an AI assistant", and the copy button under the map's problems.
- **`new Function` in `main.js`:** it is in [PixiJS](https://pixijs.com/), which draws the map with WebGL. PixiJS builds small functions that upload shader values, from its own fixed templates; no map or vault content goes into them. The plugin's own code has no `eval` or `new Function`.
- **Release files** are built by the [release workflow](.github/workflows/release.yml) with a build provenance attestation for each (from 0.3.0): `gh attestation verify main.js -R kapilsharma/ZyxMaps`.
- **Disk cache:** generated content is cached in a hidden `.zyxmaps-cache/` folder in each map project. It is read and written through `vault.adapter`, because the vault API does not see dot-folders. It can be deleted at any time.
- **Two internal Obsidian APIs**, so that a note's backlinks list the maps that link to it (as Canvas files do). Both are used defensively: if either is missing, only the maps are missing from the backlinks pane. Both are undone on unload.
  - A `metadataCache.linkUpdaters` entry for `.zyxm`.
  - A wrapper around `metadataCache.getCache` that returns a map's note links. It returns Obsidian's own result for every other file.

## Development

```sh
npm install
npm run build       # type-check, bundle, copy into the ZyxMapsDocs test vault
npm test            # engine tests (node --test)
node tools/bench/m6-check.mjs   # drives a sandboxed Obsidian on a copy of the test vault (m1- to m6-check)
```

Open `ZyxMapsDocs/` as a vault in Obsidian to try the plugin. Code layout and rules: [ADR 0004](ZyxMapsDocs/adr/0004-code-layout.md) and [CLAUDE.md](CLAUDE.md). Pushing a version tag builds a draft release ([.github/workflows/release.yml](.github/workflows/release.yml)).

## Credits and license

MIT. Uses [PixiJS](https://pixijs.com/) (MIT), [Delaunator](https://github.com/mapbox/delaunator) (ISC) and [polygon-clipping](https://github.com/mfogel/polygon-clipping) (MIT). Their licenses, and those of the packages they bring, are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

World generation is adapted from [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) by Max Haniyeu (Azgaar), MIT ([ADR 0009](ZyxMapsDocs/adr/0009-azgaar-based-world-generation.md)). Its code is in `src/engine/generate/world/`; each file names the file it comes from and what was changed, and Azgaar's license is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and in the built plugin. So far: the grid and the heightmap with all fourteen of its world types, lakes, climate, rivers, biomes, population, cultures, its name lists (73 of them; the lists built from other authors' invented languages are not included), towns, states, provinces, roads, religions and markers. The other world steps follow Azgaar's approach and are being replaced by adapted code step by step.

The city generator was written for Zyx Maps. It uses no code from other city generators, several of which are GPL-licensed.
