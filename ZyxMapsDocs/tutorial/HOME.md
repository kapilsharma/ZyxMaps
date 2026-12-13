# Zyx Maps tutorial

Welcome. This tutorial takes you from opening Zyx Maps for the first time to a world with a city in it: a world generated from a few settings, made again until you like it, then locked, reshaped by hand and changed by an AI assistant. Follow the chapters in order, one step at a time. Each step says what to do and what you should see.

You need Obsidian on a desktop computer (Windows, macOS or Linux). You don't need to know how to program.

## What Zyx Maps is

Zyx Maps draws fantasy maps inside Obsidian, from a whole world down to a city district.

- **First it generates.** Choose the kind of world in a panel (continents, an archipelago, one great landmass…), how many kingdoms and which peoples, and Zyx Maps generates it, as Azgaar's Fantasy Map Generator does: coasts, mountains, rivers, forests, kingdoms, towns, roads and names. Not happy? Press **New world** for another. Or write the land you want yourself, by name.
- **Then you change anything.** When you like it, lock it: from then on it never changes by itself. Rename a generated village, move a river, paint an island, delete a forest.
- **A map is text.** Each map is a `.zyxm` file in your vault, written in short lines like `zyx is settlement(name="Zyx", kind=city)`. You can read it, edit it, and let an AI assistant edit it.
- **Maps inside maps.** Mark an area of your world as a city, and zoom into it from the world map.

## Chapters

1. [Your first map](01-first-map.md): install, create a project, look around.
2. [Describe your world and generate it](02-describe-and-generate.md): a random world and its settings in the generation panel, or land of your own; what to do when you don't like the result, and locking the map once you do.
3. [Change the map by hand](03-edit-on-the-map.md): select, rename, move (whole islands too), draw and paint.
4. [Work with an AI assistant](04-working-with-ai.md): let an AI write or change a map, and fix what it gets wrong.
5. [Cities and other maps inside maps](05-cities-and-sub-maps.md): make a city from an area of the world and zoom into it; a region of a generated world, at finer detail.
6. [Notes, journeys, styles and export](06-notes-journeys-export.md): link places to your notes, draw a character's journey, put a map in a note, export pictures.

Reference: [the tools](tools.md), every button and key on the map.

## Words used in this tutorial

| Word | Meaning |
| --- | --- |
| Project | A folder that holds one world map and all the maps inside it, plus a small project file (`<name>.zyxmaps`) that Zyx Maps manages |
| Map | One `.zyxm` file: a world, a region, a city or a district |
| Intent | The sentences at the top of a map that say what it is about: for you and for an AI assistant. The generator reads only a few of their words |
| Generate | Let Zyx Maps make what you have not drawn or placed yourself. The same text and *seed* always give the same map |
| Seed | A number in the map's text. Change it for a different map from the same description |
| Lock | Fix what the generator made, so that it never changes again; you can still change the map by hand |
| Override | A change you made to something the generator made (a new name, a move, a deletion): a short line at the end of the map's text |
| Sub-map | A map of an area of another map: a city in a world, a district in a city |

## For whoever updates this tutorial

This tutorial must match the plugin. When a feature is added or changed, update the chapter it belongs to, and `tools.md` if a tool changes.

To check that every step still works, run `node tools/bench/tutorial-check.mjs` after `npm run build`. It follows the tutorial in a sandboxed Obsidian and saves the screenshots to `images/`.
