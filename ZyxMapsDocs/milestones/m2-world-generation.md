# M2: World generation

Status: in progress · started Dec 7, 2026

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
| 2.3 | Climate and water | Temperature (latitude, height); precipitation (prevailing winds, rain shadow); rivers by flow accumulation with depression filling; lakes; named rivers (`from`/`to`) honoured | |
| 2.4 | Biomes | Biome matrix by temperature and moisture; forests from biomes; hand-drawn forests kept | |
| 2.5 | Cultures and names | A few cultures with their own sound (G6); our own name corpora; Markov name generator; names for every unnamed feature | |
| 2.6 | Settlements and roads | Placement by score (water, coast, fertility, spacing); named settlements first, at their hints (`place`, `on`, `near`, `region`); roads by least-cost paths (G2) | |
| 2.7 | Integration | Web Worker; cache in `.zyxmaps-cache/` keyed by content hash and generator version; `generated(...)` IDs; overrides with `at=` matching; level-of-detail bands for generated geometry; regenerate command; progress in the view | |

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
- **Land outside the drawn coasts.** On a map whose land is drawn by hand, the generator adds no land outside it, unless the file asks for more: a landmass without points, or `generate landmass(...)`. Generated land keeps at least two cells away from drawn land, so the two never merge.

## Results so far (slices 2.1 and 2.2)

From `node tools/bench/m2-check.mjs` (sandboxed Obsidian, reference laptop) and `npm test`. Report: [m2-data/m2-check.json](m2-data/m2-check.json).

| Check | Result |
| --- | --- |
| Intent world: generation in the view | 78–111 ms for 10,000 cells; 3 requested landmasses filled, 2 extra islands from `generate landmass(count=2)` ([overview](m2-data/intent-overview.png), [zoomed in](m2-data/intent-zoomed.png)) |
| Thettana: generation in the view | 57–83 ms; drawn coasts unchanged; relief follows the Spine ([overview](m2-data/thettana-overview.png)) |
| Pan and zoom with relief (569 frames) | p95 16.9 ms, max 18.5 ms, none over 33 ms |
| Determinism | Same file twice: identical heights and outlines; seed + 1: different |
| Crescent "open side facing east" | Test passes: land on the west side, water on the east |
| Engine tests | 35 pass |

Open points from slices 2.1 and 2.2, to tune in later slices:
- In the intent world, the equatorial archipelago overlaps the crescent's southern arm, so some of its islands are absorbed. Requested regions should repel each other.
- Generated landmasses have no names yet (slice 2.5).
