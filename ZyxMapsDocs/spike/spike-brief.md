# M0 Spike Brief — Zyx Maps

You are running the M0 spike for Zyx Maps, an open-source, desktop-only Obsidian plugin that generates and hand-draws fantasy maps from world level down to city and district level.

Read `ZyxMapsDocs/prd.md` in full before you start. It is the source of truth for scope. This brief tells you what to find out in the spike and what to hand back.

## Purpose

The spike answers the riskiest technical questions with evidence before any architecture is fixed. Its findings feed the ADRs, which are the next step and are **not** part of this spike.

Spike code is throwaway. Optimise for learning fast, not for clean code.

## Time box

Aim for about two working days of effort. If a question can't be answered within its share of that time, stop, write down what you learned and what is still unknown, and move on.

## Questions to answer

### Q1. Renderer: what keeps pan and zoom smooth on a world-sized map inside Obsidian?

Compare three renderers with the same synthetic data:

1. SVG in the DOM
2. Canvas 2D
3. WebGL, using PixiJS or a similar MIT-compatible library

Use a synthetic "world" roughly the size Thettana will be:

- Coastlines and lakes: about 200,000 polygon vertices in total
- About 500 rivers as polylines
- About 5,000 point markers (villages, mountain icons, trees)
- About 1,000 text labels

Measure inside Obsidian desktop on this machine:

- Frame time during continuous zoom and pan: median and 95th percentile (target: 95th percentile at or under 16.7 ms; 33 ms is the acceptable limit)
- Time to first render
- Memory use

Zoom must feel like zooming an SVG: zoom toward the cursor, with both mouse wheel and trackpad pinch.

### Q2. Level of detail: can features appear by zoom level without stutter?

Using the best renderer from Q1:

- Show small markers and minor labels only above a zoom threshold, with a short fade instead of popping in, as Google Maps does
- Simplify coastlines and rivers by zoom level, for example with precomputed simplified versions per zoom band
- Check that crossing a threshold causes no visible frame drop

### Q3. Linked maps: can zooming into a child map feel continuous?

1. On the world map, let the user select an area (a polygon or rectangle).
2. Create a child map file for that area. It must carry the parent's coastline and rivers, clipped to the area and converted to the child's coordinates.
3. When the user zooms past a threshold over that area, switch to the child map. Zooming out past a threshold switches back to the parent.
4. While a modifier key (Ctrl/Cmd) is held on the parent map, outline every linked child area.

Report:

- Does the switch feel continuous, or is there a visible jump?
- Do the coastlines and rivers line up across the switch? Measure the offset.
- Which approach you recommend: switching documents, cross-fading both layers, or something else.

### Q4. Draft `.zyxm` format: can a text file describe a map that a person and an AI can both write?

Write a draft syntax, a parser to an in-memory model, a serializer, and a validator with clear error messages.

The draft must cover at least:

- A header with format version, map name, level (world, region, city or district) and seed
- Typed features: landmass, sea, river, mountain range, forest, settlement, road, label, marker
- Written intent and placement hints for generation, such as "crescent continent in the north" or a city "on a river bank"
- Named features plus "generate the rest" (names not given are generated later)
- Layers
- Links to vault notes using `[[Note name]]`
- Parent and child map links, with the child's area on the parent
- Hand-edit overrides, kept separate from generated content

If the zyxd repository (`zoeynyxx/zyxd`) is available locally or on GitHub, follow its syntax conventions where they make sense for maps, and note every place you chose to differ and why. Following zyxd is preferred, not required.

Write two example files with the draft syntax:

- `thettana.zyxm`: a world-level map
- `zoey-city.zyxm`: a city-level child of Thettana (placeholder name; the real city name will be filled in later)

Check that:

- Parsing and then serializing a file gives back the same text, or a near-identical one
- Changing one feature changes only a few lines in the file
- The validator's errors are specific enough for an AI agent to fix its own output

### Q5 (short, optional). Azgaar reuse

Look at Azgaar's Fantasy Map Generator (MIT-licensed). In no more than a page, list which parts could be reused (for example heightmap templates, river flow, biomes, name generation), how tightly coupled each is to the rest of its code, and whether you would reuse or rewrite each one. Do not port any code in this spike.

## Setup

- Create a minimal Obsidian plugin from Obsidian's official sample plugin template: TypeScript and esbuild. Set `isDesktopOnly: true` in the manifest.
- Put all spike code in `spike/` at the repo root. Don't create `src/` yet; that belongs to M1.
- Use `ZyxMapsDocs/` as the test vault and link or copy the built plugin into `ZyxMapsDocs/.obsidian/plugins/zyx-maps-spike/`.
- Generate synthetic terrain with simple noise. Real terrain generation is M2, not this spike.

## Constraints

- Desktop Obsidian only.
- No network calls from the plugin at runtime.
- Only dependencies with licenses compatible with MIT. Record every dependency and its license in the findings.
- Don't write ADRs; that is the next step.
- Don't polish the UI.
- Commit after each question is answered, with a message naming the question (for example `spike: Q1 renderer comparison`).

## Deliverables

1. `ZyxMapsDocs/spike/findings.md` containing:
   - One paragraph per question with the answer and the evidence for it
   - A table of the Q1 and Q2 measurements, with the machine they were taken on
   - A recommendation for each of the six ADRs listed at the end of `ZyxMapsDocs/prd.md`
   - Risks found, and anything in the PRD that the spike suggests changing
   - Spike code worth keeping for M1, if any
   - Every dependency tried, with its license
2. `ZyxMapsDocs/spike/zyxm-draft.md`: the draft syntax, explained with examples
3. `ZyxMapsDocs/spike/examples/thettana.zyxm` and `ZyxMapsDocs/spike/examples/zoey-city.zyxm`
4. The spike code in `spike/`

## When you finish

Report back in a short summary:

- The answer to each question in one or two sentences
- Your recommended renderer and zoom approach
- Anything you could not answer within the time box

Then stop and wait. The next step, writing the ADRs, starts only after the findings have been reviewed.
