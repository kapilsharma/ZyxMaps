# ADR 0011: Sub-maps of generated worlds: regions drawn again at finer detail, cities from their town

Status: Accepted · Dec 12, 2026 · [issue #12](https://github.com/kapilsharma/ZyxMaps/issues/12). Option B was chosen in review (Dec 12, 2026); the details below were decided while building it and are open to review. Narrows [ADR 0001](0001-zoom-model.md) decision 2 for regions of generated worlds; follows [ADR 0009](0009-azgaar-based-world-generation.md) decision 4.

## Context

A random world (ADR 0009, 0010) has kingdoms, provinces, cultures, religions, towns with their facts, roads and markers. Its sub-maps were still made the M4 way:

- **A region** copied the world's coast and rivers into its `inherited(...)` section, then generated a world of its own inside that coast: new rivers, new villages with new names, new roads. None of the world's towns, roads or borders came through, so the region did not look like the same place.
- **A city** copied the coast and rivers and knew nothing of its town: not its name, size, walls or port, nor the roads leading to it.

Two ways were weighed in review:

- **(A) Copy more:** clip everything in the area into the child's text, and add only villages and streams. Everything would match the world exactly, but the coast would be the world's coarse outline enlarged, and the copied section would be long (tens of KB).
- **(B) Draw the region again at finer detail**, as Azgaar's own "submap" tool does (`resample.ts`, MIT): lay the world's heights on a finer grid, trace the coast and lakes again, then put the world's towns, roads, borders, rivers and markers back on top in the same places. It looks like a real close-up map. The region's coast is finer than the world's, so the two do not match line for line.

**B was chosen.** ADR 0009 decision 4 already says a sub-map is "generated from its part of its locked parent".

## Decision

### Regions

1. **A region of a random world is drawn from its parent** while it is in step 1. A region "of a random world" means: level region, with `parent:` and `area:`, whose parent is a random world by its own text (`isRandomWorld`).
2. **What it takes** (`src/engine/generate/parent-part.ts`): the parent as the plugin shows it, from its snapshot with its edits and moves. Specifically:
   - the parent's land cells near the area (centre, height, biome);
   - its land and lakes;
   - its rivers (with widths);
   - its towns, roads and markers;
   - its states, provinces, cultures, religions and hand-drawn regions;
   - where it has snowy peaks.

   All of it is scaled into the region's units.
3. **How it is drawn** (`src/engine/generate/region.ts`):
   - **Land and lakes:** a finer cell grid (12,000 cells). Each cell is land where the parent's land is, sampled through smooth noise, so the coast and lake shores bend at the finer scale by up to about a third of a parent cell. Towns always stay on land.
   - **Heights:** each cell's height comes from the parent's nearby cells, weighted by distance, with a little detail of its own. Its biome is that of the nearest parent cell.
   - **What is put back:** the parent's rivers, roads, towns and markers, as they are. The states, provinces, cultures and religions are traced again on the finer cells, so their borders meet the new coast.
   - **Ids and names:** everything that comes from the parent keeps its id, name and attributes. A town that is `generated.settlement.9` with `state=generated.state.3` on the world is the same on the region.
   - **What is new:** forests (named in the speech of their culture) and the hill and mountain icons, from Azgaar's relief rules on the finer cells.
4. **The seed changes only the small detail:** the bends of the coast, the forests and the hills. The panel's button is **New details**.
5. **The region copies nothing into its text.** It has no `inherited(...)` section, and its `parent:` and `area:` are all it needs. The plugin does not show warning ZYXM036 for it.
6. **Its cache key** is its text plus a hash of what it takes from the parent. So an edit to the parent in the area draws the region again, as long as the region is in step 1.
7. **Locking the region** saves its own snapshot (ADR 0008). From then on it never reads its parent; changes to the parent do not reach it.
8. **A missing parent:** a region in step 1 whose parent can't be found can't be drawn: warning ZYXM041.

### Cities

9. **A city of a generated world or region** (the parent shown has generated states) keeps its `inherited(...)` section. The section also holds:
   - the parent's roads that enter the area (not sea routes);
   - the towns in it, hidden (`display=none`), with their facts: population, port, walls, citadel, temple, plaza, shanty.
10. **A new city map starts from its town**, the most important one in the area:
    - its intent describes the town;
    - its districts number from 3 to 8, by population;
    - its harbour, citadel, temple, market and slums become named districts;
    - it gets a wall only if the town is walled, with a gate for each road that comes in.

    The sub-map dialog suggests the town's name.
11. **The city generator** puts the city's middle at its town and turns a gate toward each road that comes in. It draws no wall for a town without walls, unless the file asks for one. A city of a hand-drawn world is made as before.

### Both

12. **A sub-map is made from a locked map:** the sub-map tool asks to lock the parent first.

## Consequences

- **Zooming in** on a world gives a region that is visibly the same place, with more detail: the same kingdoms, towns, roads and names. A city knows what its town is.
- **The cross-fade** between world and region (ADR 0001 decision 3) no longer matches the coast to a fraction of a pixel. The region's coast bends away from the world's by up to about a third of a world cell. Towns, roads, rivers and borders still match.
- **A region needs its parent in step 1.** ADR 0001 rejected reading a parent at load time for v1. Here it is only while the region is being made: a locked region has its snapshot and opens alone.
- **Changes to a world after a region is locked do not reach the region** (renaming a kingdom, say). A later issue could carry names over.
- **Snapshots are large:** a world's is about 2.4 MB, and a region's about 1.8 MB, mostly land cells for shading. Rounding or packing them can come later.
- **Regions of hand-drawn worlds, and cities of hand-drawn maps,** are unchanged.
- **Test maps:** a generated Thettana (world, a region and the city of Zyx) is made by `tools/test-maps.ts`, for local testing only: it is not in git (decided in review). The hand-drawn Thettana stays in git as `TestMaps/Handmade/`.
- **Older maps are not converted.** ADR 0010 said #12 would convert random worlds made before it (`region` to `state`) and overrides with `at=`. It was decided in review (Dec 12, 2026) to make new generated test maps instead. Older maps still open as they did.

## Alternatives considered

- **(A) Copy more of the parent into the child's text:** exact, but coarse close up and long to read. Rejected in review.
- **Regenerate the region's rivers on the finer grid**, as the region's own: more detailed, but different from the world's rivers and their names. Rejected: the world's rivers are put back, as Azgaar's tool does.
- **Add villages and roads of the region's own:** more to see close up, but towns the world does not know. Left for later: Azgaar's submap adds none.
- **Mark a region of a world in its text** (for example `inherited(..., detail=finer)`): the file would say what it is without its parent. Not needed for now: the parent's own text says it is a random world.
