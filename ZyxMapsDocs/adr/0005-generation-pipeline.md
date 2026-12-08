# ADR 0005: Generation pipeline and the AI constraint layer

Status: Accepted · Dec 7, 2026. Decisions 4–7 superseded by [ADR 0009](0009-azgaar-based-world-generation.md) (Dec 8, 2026): generate, then lock and edit; world steps adapted from Azgaar's code.

## Context

Generation must:

- turn a seed and a few written instructions into a believable world (G1, G2, G3, G6, G7);
- regenerate an area without losing hand edits (G4);
- be deterministic (same seed, intent and overrides give the same map);
- run off the main thread, in seconds, with progress shown.

[ADR 0002](0002-source-format.md) relies on fast, deterministic regeneration, because generated geometry is no longer stored in the file.

Azgaar's Fantasy Map Generator (MIT) is the reference ([findings, Q5](../spike/findings.md#q5-azgaars-fantasy-map-generator-reuse-or-rewrite)). It runs an ordered pipeline over a Voronoi cell graph: grid, heightmap, climate, rivers, biomes, cultures, settlements, states, routes. Its heightmap templates are plain data in a small step language, and its biome rules are nearly self-contained. Its rivers, names and political steps share global `grid` and `pack` state and replace `Math.random`.

The spike did not test generation; only a noise stand-in was built.

## Decision

1. **The pipeline is an ordered list of pure steps**, each of the form `(state, constraints, random) → state`. It runs in a Web Worker and reports progress after each step. The v1 world steps are:
   - cell graph
   - heightmap
   - hand-drawn land and water applied as fixed constraints
   - temperature and precipitation
   - rivers and lakes
   - biomes
   - cultures and name bases
   - settlements
   - roads
   - names
   - labels and ranks
2. **Data model:** a Voronoi cell graph, as in Azgaar, built with Delaunator (ISC). Cells hold elevation, climate, biome, culture and the ID of the feature they belong to. Generated features (coasts, rivers, settlements, roads) are extracted from the cells as vector features in the map model. The renderer and the file only ever see features, never cells.
3. **Randomness:** one seeded random function (for example Alea or mulberry32) is passed explicitly into every step. Each step derives its own sub-seed from the map seed and the step's name, so a change in one step does not reshuffle the steps after it. `Math.random` is never used or replaced.
4. **AI constraint layer.** Intent is turned into a small set of **structured constraints**:
   - `region`, `shape`, `size`, `on`, `near`, `place`, `from`/`to`, `count`, `rank`;
   - heightmap template names taken from Azgaar's vocabulary (archipelago, pangea, mediterranean, ...).
   Sources are the feature attributes in the `.zyxm` file and the `intent:` lines the parser recognises. Free text the generator does not understand is kept and shown to the user as "not used by the generator"; it is never guessed at. The supported set starts small and grows with tests (PRD risk: "generated maps ignore written intent").
5. **Named and hand-drawn features are fixed inputs.** A hand-drawn coastline masks the heightmap. A named settlement with `place=river-mouth` is placed first, and the rest of the generation adapts around it. `generate` lines fill in the remainder.
6. **Regenerating an area (G4)** re-runs the steps after the heightmap inside a region mask, with the area's border cells fixed. The same mechanism makes a child map honour its inherited edges ([ADR 0001](0001-zoom-model.md)).
7. **Azgaar is a guide, not a rule.** We follow its proven model where it fits, and change it freely for our needs. Zyx Maps does not embed or call Azgaar's generator. It makes no promise to import, export or stay compatible with Azgaar's map files. Reuse, with credit in the README and in the source headers:
   - **heightmap templates and step functions:** ported;
   - **biome matrix and rules:** ported;
   - **name-base data:** reused;
   - **rivers, lakes, names generator, cultures, settlements, states, routes:** rewritten, using Azgaar as the reference;
   - **climate steps:** to be assessed early in M2.
   No code is copied without its MIT notice, and no GPL code is used.
8. **City generation (G5, a Should)** is a separate pipeline (walls, districts, main streets), decided when M6 starts. It uses the same step and random rules.

## Consequences

- Generation can be tested headlessly, step by step, with snapshot tests per seed.
- Porting Azgaar means removing its globals and DOM access, step by step, for the parts we reuse.
- Determinism holds within one JavaScript engine version. Floating-point and library changes can still alter output, so the generator version is part of the cache key ([ADR 0002](0002-source-format.md)), and output-changing releases say so.
- The Voronoi cell graph decides how fine generation can be at world scale. Region and city maps run their own pipelines at their own scale, from their inherited edges.
- Open: the step that extracts features from cells must give **stable feature IDs** ([ADR 0006](0006-overrides.md)).

## Alternatives considered

- **Embed or call Azgaar's generator whole:** fastest to a first world, but its shared global state, DOM access and `Math.random` replacement conflict with workers, determinism and the overrides model. Rejected.
- **Grid (raster) model instead of a cell graph:** simpler, but rivers, coasts and regions look blocky, and Azgaar's proven methods would not transfer. Rejected for world and region maps.
- **Letting an LLM interpret intent at runtime:** this conflicts with "no network calls", and it isn't deterministic. Rejected. AI agents act by writing the `.zyxm` file, not inside the generator.

## Evidence

[findings, Q5](../spike/findings.md#q5-azgaars-fantasy-map-generator-reuse-or-rewrite) · PRD G1–G7 and the non-functional requirements
