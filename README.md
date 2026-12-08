# Zyx Maps

An Obsidian plugin for fantasy maps, from a whole world down to a city district, stored as readable text in your vault.

> **Early development (M1 of 7).** Maps can be written as text, checked, shown with smooth pan and zoom, and exported to SVG. Generation, drawing tools and zooming into linked city maps come in later milestones. See the [roadmap](ZyxMapsDocs/prd.md#milestones).

This project is **AI-generated and human-guided**: the code and docs are written by Claude (Anthropic) under the direction of the author, who sets the goals, reviews the decisions and accepts each step. The whole journey is public in [`ZyxMapsDocs/`](ZyxMapsDocs/): the [product requirements](ZyxMapsDocs/prd.md), the [M0 spike and its measurements](ZyxMapsDocs/spike/findings.md), the [architecture decisions](ZyxMapsDocs/adr/README.md) and the [milestones](ZyxMapsDocs/milestones/).

## What a map looks like

A map is a `.zyxm` file. Its syntax follows [Zyxd](https://github.com/ZoeyNyxx/zyxd): `name is type(attributes)`, `#` comments, indented blocks.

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
  aurelan is landmass(name="Aurelan", shape=crescent, region=north, note=[[Aurelan]]):
    1746,828 1749,847 1746,863 1741,877 1734,890 1727,902 1718,914 1709,925
    ...

political is layer():
  zyx is settlement(name="Zyx", kind=city, x=1199, y=622, note=[[Zyx (city)]])
  generate settlement(count=60, kind=village)
```

The format: [ZyxMapsDocs/zyxm-for-ai.md](ZyxMapsDocs/zyxm-for-ai.md), a complete reference written for AI agents and people alike. Test maps: [ZyxMapsDocs/TestMaps/](ZyxMapsDocs/TestMaps/).

## In Obsidian

- `.zyxm` files open in a map view. Drag to pan; zoom with the mouse wheel or a trackpad pinch, toward the cursor. Double-click to fit the map.
- **Source mode** (the `</>` button) shows the text. Changes are saved and the map updates as you type.
- **Problems** are listed under the map, each with a line, a code and a suggested fix. Click one to jump to its line, or **Copy problems** to paste them to an AI assistant.
- The map reloads when the file changes outside Obsidian, for example when an AI agent edits it.
- **Export** (the download button) writes an `.svg` next to the map.
- **Projects:** the *New map project* command creates a folder with a project file (`<name>.zyxmaps`) and a world map. Maps link to each other inside their project only, so several projects can share a vault.

Desktop only. No network access and no telemetry: everything stays in your vault.

## For AI agents and scripts

Give your agent [ZyxMapsDocs/zyxm-for-ai.md](ZyxMapsDocs/zyxm-for-ai.md): with it and these commands, it can write maps without Obsidian.

```sh
node tools/zyxm.ts check maps/world.zyxm      # problems as file:line:column: severity code: message
node tools/zyxm.ts render maps/world.zyxm -o world.svg   # as the plugin shows it, generated content included
node tools/zyxm.ts refresh maps/cities/port.zyxm         # a child map: copy its parent's coasts and rivers in
```

`check` exits with 1 when there are errors, so an agent can loop until its map is valid. Requires Node 22.18 or later; Node runs the TypeScript directly.

## Development

```sh
npm install
npm run build       # type-check, bundle, copy into the ZyxMapsDocs test vault
npm test            # engine tests (node --test)
node tools/bench/m1-check.mjs   # opens the test maps in a sandboxed Obsidian and measures
```

Open `ZyxMapsDocs/` as a vault in Obsidian to try the plugin. Code layout and rules: [ADR 0004](ZyxMapsDocs/adr/0004-code-layout.md) and [CLAUDE.md](CLAUDE.md).

## Credits and license

MIT. Uses [PixiJS](https://pixijs.com/) (MIT), [Delaunator](https://github.com/mapbox/delaunator) (ISC) and [polygon-clipping](https://github.com/mfogel/polygon-clipping) (MIT). World generation (from M2) is guided by [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) (MIT); any reused algorithm or data is credited where it is used.
