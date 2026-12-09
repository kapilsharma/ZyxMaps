# Zyx Maps

An Obsidian plugin for fantasy maps, from a whole world down to a city district, stored as readable text in your vault.

Describe a world in a few lines and Zyx Maps generates it. You can then draw over anything it made: coasts, rivers, roads, forests, names. Zoom into a city and keep going, down to a single district. Each map is a `.zyxm` text file in your vault: you can read it, diff it in Git, and have an AI agent write it.

This project is **AI-generated and human-guided**: the code and docs are written by Claude (Anthropic) under the direction of the author, who sets the goals, reviews the decisions and accepts each step. The whole journey is public in [`ZyxMapsDocs/`](ZyxMapsDocs/): the [product requirements](ZyxMapsDocs/prd.md), the [spike and its measurements](ZyxMapsDocs/spike/findings.md), the [architecture decisions](ZyxMapsDocs/adr/) and the [milestones](ZyxMapsDocs/milestones/).

## What it does

**Generate**
- Worlds and regions: terrain, relief, coasts, rivers, lakes, forests, settlements, roads, and names in several cultures' sounds.
- Cities: districts, a wall with gates, main roads and streets, around the coast and rivers of the world they are in.
- Generation follows what the file says: named features, hints like `place=river-mouth` or `hint="south bank"`, and `generate settlement(count=30)`. The same file and seed always give the same map.
- Lock a map once you like it: what was generated is saved next to it and never changes again, while you go on editing by hand.

**Draw**
- Tools for rivers, roads, walls, borders, labels, a land/water/forest/region brush, map symbols (stamps) and journeys.
- An inspector for any feature. Move a whole island, and everything on it comes along.
- Every edit becomes plain text in the file, including changes to generated features.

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
2. Run the command **Zyx Maps: New map project**. It creates a folder with a project file and a world map.
3. Write a few intent lines and named features in the map's text (the `</>` button), or paint land with the brush. The map regenerates as you type.
4. Select the sub-map tool (M), drag an area around a city, and zoom in.

A small world, complete:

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

The format is described in full in [ZyxMapsDocs/zyxm-for-ai.md](ZyxMapsDocs/zyxm-for-ai.md). Complete test maps (a world, a city and a district) are in [ZyxMapsDocs/TestMaps/](ZyxMapsDocs/TestMaps/).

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
