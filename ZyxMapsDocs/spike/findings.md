# M0 spike findings

Dec 7, 2026. Branch `spike/m0`. Brief: [spike-brief.md](spike-brief.md). Draft format: [zyxm-draft.md](zyxm-draft.md). Raw numbers and screenshots: [data/](data/).

## Summary

| Question | Answer |
| --- | --- |
| Q1 Renderer | **WebGL (PixiJS 8)** is the only one that holds 60 fps on a Thettana-sized world: p95 frame 16.8–18.2 ms. Canvas 2D runs at ~10 fps (median 100 ms), SVG at ~6 fps (median 166 ms). |
| Q2 Level of detail | Works without stutter once each zoom band's geometry is built ahead of time. Threshold frames match all other frames, except one 33–50 ms frame at the first 2× crossing of a session. |
| Q3 Linked maps | Continuous. The child's coastline and rivers sit within **0.016 px** of the parent's at the switch, and no frame drops at the switch. Recommended: separate documents, joined by a short **cross-fade** over a zoom band. |
| Q4 `.zyxm` draft | A Zyxd-style text format works. Parse + serialize returns the exact text, one moved feature changes one line, and every error has a code, a position and a fix. |
| Q5 Azgaar | Reuse the heightmap templates and the biome matrix; rewrite rivers and names with Azgaar as the reference. FMG is MIT, now mostly TypeScript, but its generators share global `grid`/`pack` state. |

## Machine and method

| | |
| --- | --- |
| CPU | Intel Core i5-1135G7 @ 2.40 GHz (a mid-range 2020 laptop CPU) |
| GPU | Intel Iris Xe (integrated), ANGLE / Direct3D 11 |
| RAM | 16 GB |
| Display | 1920 × 1080 at 60 Hz, scaling 125 % (devicePixelRatio 1.25) |
| OS | Windows 11 Home |
| Obsidian | 1.15.1 (Electron 43.8.3, Chromium 150) |
| Map view | 1600 × 922 CSS px (2000 × 1153 device px) |

All measurements were taken inside Obsidian desktop. A script (`spike/bench/obsidian.mjs`) starts a separate Obsidian with its own settings folder and remote debugging. It opens this vault, enables the plugin and drives it over the Chrome DevTools Protocol, so the owner's running Obsidian was never touched. Each renderer ran after a fresh window reload, twice.

**Synthetic world** (`spike/src/world/synth.ts`, seed 4821): 200,544 coastline and lake vertices in 2,193 rings, 500 rivers (27k vertices), 5,000 markers (villages, mountains, trees) and 1,000 labels, on a 4096 × 2048 map.

**Scripted path**: zoom in 1× → 64× toward a point on a coast, pan in a circle, zoom back out, pan at the overview. That is 900 frames, one camera step and one draw per frame. "Frame" is the interval between `requestAnimationFrame` callbacks, so it includes GPU and compositor time. At 60 Hz, 16.7 ms is a perfect frame. SVG ran a shorter path (180 frames) because each frame took so long.

## Q1. Renderer

| Renderer | Frame median (ms) | p95 | p99 | Max | Frames > 33 ms | JS draw p95 | First render (ms) | Renderer process (MB) | GPU process (MB) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SVG, markers at screen size | 166 | 333–350 | 400–417 | 450 | 99 % | 11–12 | 435–495 | 267–278 | 182–261 |
| SVG, everything scales with the map | 167 | 283–333 | 300–533 | 533 | 99 % | 0.6 | 470–479 | 226–234 | 213–284 |
| Canvas 2D | 100 | 283–300 | 333 | 417 | 99.8 % | 11 | 630–698 | 163–166 | 198–280 |
| **PixiJS 8 (WebGL)** | **16.7** | **16.8–18.2** | **16.9–19** | **20** | **0** | 9.6–9.8 | **437–529** | 239–244 | 327–347 |

Two runs each, shown as ranges. Process memory is after the run; the baseline with only the world data loaded was about 140 MB renderer and 140–500 MB GPU, and the GPU figure moves a lot between reloads. JS heap growth: SVG and Canvas ~0 MB, Pixi +69 MB. Full data: [data/q1-renderers.json](data/q1-renderers.json) and [data/q1q2-pixi-lakes-painted.json](data/q1q2-pixi-lakes-painted.json).

- **SVG and Canvas are limited by rasterizing paths, not by JavaScript.** Their JS draw time is 1–12 ms, but each frame takes 100–170 ms, because Chromium re-tessellates 200k vertices of filled path every frame. Simplifying helps Canvas (Q2: median 50–67 ms), but not enough.
- **WebGL keeps the geometry on the GPU**, so zoom and pan only change a transform. All its frames are within 3.5 ms of perfect.
- **Zoom toward the cursor works with both inputs.** Real input events were sent through DevTools: mouse wheel (smoothed over a few frames) and Ctrl+wheel, which is how Chromium delivers a trackpad pinch. The map point under the cursor stayed put to within the event's own coordinate rounding (0.4 px, magnified by the zoom factor). A physical trackpad was not tried.
- **Trap found: dynamic bitmap fonts.** Pixi's default `BitmapText` with a style object made the GPU process grow to **3.7 GB** for 1,000 labels. Installing two bitmap fonts once (`BitmapFont.install`) fixes it (+0 MB). M1 must install label fonts explicitly.
- **Trap found: holes in fills.** Cutting lakes out of the land with Pixi's `cut()` produced long slivers of land across the sea ([data/q1-pixi-cut-slivers.png](data/q1-pixi-cut-slivers.png); Canvas draws the same data correctly). Painting lakes as their own fills on top of the land fixes it, and also made first render faster. Fills must not depend on hole triangulation; see Risks.

**Recommendation:** WebGL through PixiJS for the editor view. SVG stays the export format (E1), produced from the same model rather than from the screen.

## Q2. Level of detail

The PixiJS renderer with:

- **Five geometry bands**, starting at 1×, 2×, 4×, 8× and 16× zoom. Each is simplified with Douglas–Peucker to 0.5 screen px at the band's lowest zoom, and features under 1 px are dropped. Vertex counts: 14k / 24k / 36k / 62k / 200k (full). Building all bands takes 89 ms.
- **Priority tiers** for markers and labels: tier 1 always, then from 2×, 4× and 8×. Each tier fades in or out over 200 ms when its threshold is crossed, Google Maps style. At the overview, 30 labels and ~100 markers show instead of 1,000 and 5,000.
- **Label size** grows slowly with zoom (1 + 0.12·log₂ zoom), clamped between 1× and 1.35× its base size.

| Config | Frame median | p95 | p99 | Max | Frames > 33 ms | JS draw p95 | First render (ms) | JS heap Δ (MB) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pixi, no LOD | 16.7 | 16.8–18.2 | 16.9–19 | 20 | 0 | 9.6–9.8 | 437–529 | +69 |
| Pixi + LOD, bands built on first view | 16.7 | 16.9 | 17.1–17.4 | **233–250** | 4 | 4.6–4.9 | 320–392 | +118 |
| **Pixi + LOD, bands built in idle time** | **16.7** | **16.9** | **17.0** | **33–50** | **0–1** | **4.5–5.0** | **269–285** | +118 |
| Canvas + LOD (for comparison) | 50–67 | 100–133 | 133–150 | 217 | 67–81 % | 0.9 | 816–832 | +3 |

Frames within 200 ms after a threshold crossing compared with all other frames ([data/q2-crossings-final.txt](data/q2-crossings-final.txt)):

| | n | Median | p95 | Max |
| --- | --- | --- | --- | --- |
| Near crossings | 112 | 16.7 | 16.8–16.9 | 33–50 (one frame: first 2× crossing) |
| Elsewhere | 787 | 16.7 | 16.8–16.9 | 17.1–17.2 |

- **Crossing a threshold costs nothing once the band exists.** Before the fix, the first crossing into each band dropped one long frame (50, 50, 83 and 233–250 ms at 2×, 4×, 8× and 16×), because Pixi triangulates a Graphics object the first time it is drawn. Zooming back out was always clean. Rendering each band once into a 1×1 texture during idle time after the first frame removes all but one of them.
- **One frame remains**: 33–50 ms at the first 2× crossing per session, where band 1 and tier-2 labels first appear together. I didn't find the cause within the time box. It stays within the 33 ms limit in 3 of 4 runs.
- LOD halves JS draw time (labels and markers are culled by tier) and speeds up first render, at a cost of +49 MB heap for the extra bands.

**Recommendation:** precomputed bands, triangulated off the main thread (in M1, a Web Worker that builds the vertex buffers) plus per-tier fades. Place names get a `rank` in the format (see [zyxm-draft.md §11](zyxm-draft.md#11-zoom-priority-from-spike-feedback)).

## Q3. Linked maps

What was built (`spike/src/linked/`, `spike/src/world/clip.ts`):

1. **Shift-drag** on the world map selects a rectangle.
2. The plugin clips the coastlines (Sutherland–Hodgman), lake shores and rivers (Liang–Barsky) to the rectangle and scales them to child units (×40, so the child is 2560 units wide). It writes `spike-maps/child-1.zyxm` with the Q4 serializer: frontmatter with `parent` and `area`, an `inherited(...)` section, and a streets layer. It appends one `submap(...)` line to the parent file. Clip took 15 ms, writing 21 ms, and the file is 4.7 KB (3 land pieces, 10 river pieces).
3. When the child area fills 30 % of the view, the child file is loaded in the background (27–52 ms: parse plus GPU geometry). When it covers the whole view, the view switches to the child (with hysteresis: back to the parent below 90 %). The child has its own camera, derived from the parent's: scale ÷ 40, origin (parent origin − area) × 40.
4. **Holding Ctrl** outlines every linked child area on the parent ([data/q3-ctrl-outlines.png](data/q3-ctrl-outlines.png)).

Measurements ([data/q3-linked.json](data/q3-linked.json)), at a river mouth on a sea coast:

| | Result |
| --- | --- |
| Child outline vs parent outline, in parent units | mean 0.0003, max 0.0006 |
| Same, in screen px at the switch (64×) | mean 0.008, max **0.016** |
| Pixels that differ, parent-only frame vs child-only frame at the switch camera | **0.04 %**: single pixels along 1-px lines, from rasterizing at a different transform ([data/q3-switch-diff.png](data/q3-switch-diff.png)) |
| If the switch happened while the parent still showed band 3 (simplified) | up to **3.7 px**: a visible jump |
| Frames around the switch (±2), both directions | max 16.8 ms, in both modes |
| Frames during the cross-fade (78 frames) | max 17.5 ms |
| Whole zoom-in/zoom-out path | p95 16.9 ms. One 33 ms frame at ~20× when the child loads on the main thread, plus the known first-2× frame |

Before and after the switch: [data/q3-before-switch.png](data/q3-before-switch.png), [data/q3-after-switch.png](data/q3-after-switch.png). The coast and rivers stay where they are, and the child's streets appear.

- **Does it feel continuous?** By every measure, yes: no offset you can see, and no dropped frame at the switch. "Feel" was judged from measurements and screenshots only. To try it by hand: run the command *Zyx Maps (M0 spike): Linked maps (cross-fade)*, shift-drag an area, then zoom in.
- **Alignment needs two rules.** (1) The child inherits the parent's full-detail geometry, never a simplified band. (2) The switch zoom lies inside the parent's full-detail band, otherwise the outlines jump by up to the band's tolerance.
- **Hard switch vs cross-fade.** Both measured the same. The hard switch shows only the child's area, which leaves blank space when the view's shape doesn't match the area's. The cross-fade keeps the parent drawn around the child while the child fades in over a zoom range (60–100 % coverage in the spike), so new detail appears gradually instead of popping in.

**Recommendation:** keep **separate documents**: each map is its own `.zyxm` and its own render tree, so memory and file size stay bounded per level. Join them with a **cross-fade over a zoom band**. While the child fades in, keep the parent visible but muted outside the child's area. Preload the child off the main thread when its area is approaching. Don't use "continuous refinement" (one ever-deeper document): nothing in the spike needed it.

## Q4. `.zyxm` draft

Deliverables: [zyxm-draft.md](zyxm-draft.md) (syntax, with examples and a list of where it differs from Zyxd), [examples/thettana.zyxm](examples/thettana.zyxm), [examples/zoey-city.zyxm](examples/zoey-city.zyxm). Code: `spike/src/zyxm/` (parser, serializer, validator; no Obsidian imports). Tests: `spike/test/zyxm.test.ts`, 10 tests, all passing.

| Check | Result |
| --- | --- |
| Parse then serialize, both examples | Byte-identical |
| Untidy spacing | Normalised; nothing else changes |
| Move one settlement | 1 line changed |
| Move one point of a hand-drawn coast | 1 line changed (eight points per line) |
| Add a feature | 1 line added |
| Child map written by code (Q3) | Validates; parent gets a one-line diff |
| A deliberately broken file (typical AI mistakes) | 21 problems, each with a code, line and column, and a fix; "did you mean" for misspelled types, attributes, names and keys ([data/q4-broken-problems.txt](data/q4-broken-problems.txt)) |
| Whole synthetic world stored as geometry | 3.2 MB, 37k lines; serialize 20 ms, parse 78 ms, validate 107 ms ([data/q4-scale.json](data/q4-scale.json)) |

It covers every item in the brief: header (version, name, level, seed, size); typed features; free-text `intent:` lines and placement hints, both structured (`region=`, `on=`, `near=`, `place=`) and free (`hint="..."`); named features plus `generate type(count=...)`; layers; `note=[[...]]` links; parent and child links on both sides; and three kinds of content kept apart: hand-written layers, `generated(...)`, and `overrides:`.

Not tested: whether an AI agent can write a valid file **from the docs alone** (PRD success criterion). The broken file and its messages were written by the spike author, not by an independent agent. That test belongs early in M1.

## Q5. Azgaar's Fantasy Map Generator: reuse or rewrite

FMG is MIT (© 2017–2024 Max Haniyeu). The repository is now mostly TypeScript under `src/`, with a generation pipeline (`src/model/generation-pipeline.ts`) that runs ordered steps: grid, heightmap, temperatures, precipitation, regraph, rivers, biomes, cultures, burgs, states, routes, and more. The generators are classes, but they share state through globals: `globalThis.grid` and `globalThis.pack` (`src/model/globals.ts`), an `options` object, and `Math.random` reseeded with Alea from the map seed.

| Part | Where | Coupling | Verdict |
| --- | --- | --- | --- |
| Heightmap templates | `src/data/heightmap-templates.ts` | None: data, a step language ("Hill 1 90-100 44-56 40-60", plus Range, Trough, Pit, Strait, Mask, Smooth, Add, Multiply, Invert) | **Reuse with credit.** A ready-made vocabulary for intent such as "archipelago", "pangea" or "mediterranean" (G3) |
| Heightmap generator | `src/model/physical/heightmap-generator.ts` (~18 KB) | Medium: global `grid` and `options`, replaces `Math.random`, uses `document` and `Image` for image heightmaps | **Port the step functions**, passing in the grid and a seeded random function instead of globals |
| Rivers and lakes | `src/model/physical/river-generator.ts` (~41 KB), `lakes.ts` | High: reads and writes `pack` cells, features and rivers; depends on Lakes, Features, Toponyms and precipitation | **Rewrite**, using its flux accumulation, depression filling and river widening as the reference. Our rivers must also snap to hand-drawn terrain (D2) |
| Biomes | `src/model/physical/biomes-generator.ts` (~9 KB) | Low: reads temperature and precipitation, writes the biome per cell, deterministic | **Reuse the biome matrix and rules** almost as is |
| Climate | `temperature-generator.ts`, `precipitation-generator.ts` | Not read | Likely port; check coupling in M2 |
| Names | `src/model/society/names/` (generator, name bases, sound rules, toponyms) and `src/data/name-bases/` | Not read; large subsystem | **Reuse the name-base data** (per-culture corpora give the "different sound per region" in G6); write a smaller generator |
| Cultures, burgs, states, routes | `src/model/society/`, `political/`, `economy/` | High, all on `pack` | **Use as reference only** for M2 settlement placement and roads (G2) |
| Voronoi graph | `src/model/graph/` | Core of everything above | Decide in the generation ADR. The cell graph is what makes FMG's generators work; adopting it means adopting its data model |

No code was ported in the spike. Coupling for the rows marked "not read" is unverified.

## Recommendations for the six ADRs

1. **Zoom model:** nested sub-maps, each a separate `.zyxm`, joined by a cross-fade over a zoom band. The child stores its inherited outlines, taken from the parent at full detail. The switch threshold lies inside the parent's full-detail band. Children are preloaded off the main thread as the user approaches. Ctrl outlines come from the parent's `submap` lines.
2. **Source format:** a Zyxd-style text format as drafted. SVG for export only. Store intent, named or hand-drawn features and overrides. **Do not store bulk generated geometry in the file** (a full world is 3 MB); regenerate it from the seed and cache it outside the file, for example in the plugin's cache folder, keyed by a hash of the file. Inherited outlines in a child are small (5 KB) and are stored, with the parent's content hash, so the plugin can detect when the parent changed.
3. **Renderer:** WebGL through PixiJS 8 for the editor view. Install bitmap fonts explicitly, paint holes instead of cutting them, build geometry in a worker, and prewarm LOD bands. Keep a thin renderer interface so a second backend (for example, Canvas for small embeds, O2) stays possible.
4. **Code layout:** one repo as planned. `src/engine/` gets the model, `.zyxm` parser/serializer/validator, clipping, simplification and generators, all runnable in plain Node (the spike's tests ran with no build step, using Node's type stripping). `src/plugin/` gets the views and the Pixi renderer. Keep a headless performance harness like `spike/bench/` as a regression check.
5. **Generation pipeline and AI constraint layer:** an ordered pipeline of pure steps, (state, random) → state, in a worker. Intent is read into a small set of structured constraints (`region`, `shape`, `size`, `on`, `near`, `place`), starting from FMG's template vocabulary. Free-text hints are kept and shown, not guessed at.
6. **Overrides:** overrides refer to generated features by **stable IDs** and are re-applied after regeneration. The open problem is making IDs stable when the seed or intent changes (for example, by matching the regenerated feature that is nearest in place and type). This needs its own experiment in M3; the spike did not test it.

## Risks found

| Risk | Evidence | Mitigation |
| --- | --- | --- |
| Pixi fill triangulation breaks on real coastlines (holes, touching rings) | Slivers with `cut()` | Paint lakes over land; clean polygons in the engine (no self-intersections); a visual snapshot test |
| GPU memory blow-up from text | 3.7 GB with dynamic bitmap fonts | Explicit font install; a memory check in the perf harness |
| Main-thread hitches from geometry builds and child loads | 50–250 ms first-crossing frames; 33 ms child load | Worker-built buffers, idle prewarm, preloading |
| Label clutter | Owner feedback during the spike; 1,000 labels overlap at the overview | `rank` tiers (done in the spike); label collision (not done) |
| Stable IDs for overrides | Not tested | ADR 6 experiment in M3 |
| Generated geometry in the text file | 3.2 MB | Cache outside the file (ADR 2) |
| Bundle size | Plugin `main.js` is 1.8 MB with PixiJS | Acceptable for a desktop plugin; import only the Pixi parts used |
| Performance numbers come from one machine at 60 Hz | | Re-run `spike/bench/q1.mjs` on a 120 Hz display and on macOS before M1 ends |

## PRD changes the spike suggests

- **Non-functional, responsiveness:** replace "smooth frame rate on a mid-range laptop" with a measured target: p95 frame ≤ 16.7 ms during pan and zoom with 200k coastline vertices, 5k markers and 1k labels, on an Intel Iris Xe class laptop.
- **Risks table:** "Spike Canvas/WebGL against SVG; keep SVG for export only" is now answered: WebGL, with SVG for export only.
- **Core concepts, sub-map:** add that a child inherits the parent's *full-detail* outlines, and that the switch zoom lies in the parent's full-detail band.
- **Core concepts, seed and overrides:** say that generated geometry is cached, not stored in the `.zyxm` file.
- **Functional:** add a rank (zoom priority) to features and a label-size limit (from owner feedback), and label collision as a Should.
- **Platform and constraints:** the spike used `ZyxMapsDocs/` as both docs folder and test vault, as `CLAUDE.md` says. The brief's `docs/` and `dev-vault/` paths should be updated to match.

## Spike code worth keeping for M1

| Code | Keep as |
| --- | --- |
| `spike/src/zyxm/` parser, serializer, validator | Starting point for `src/engine/format/`: rewrite with full tests, keep the message style and codes |
| `spike/src/world/lod.ts` (Douglas–Peucker, bands, tier fader) and `clip.ts` | Port to the engine with tests |
| `spike/src/view/camera.ts` (zoom at cursor, wheel and pinch) | Port to the plugin view |
| `spike/bench/obsidian.mjs` and `q1.mjs` | Performance regression harness in sandboxed Obsidian |
| `spike/src/world/synth.ts` | Synthetic load-test world (not a generator) |
| SVG and Canvas renderers, `linked.ts` | Throw away |

## Dependencies tried

| Package | Version | License | Use |
| --- | --- | --- | --- |
| pixi.js | 8.23.0 | MIT | WebGL renderer (runtime) |
| earcut (via pixi.js) | 3.2.4 | ISC | Polygon triangulation |
| eventemitter3, colord, parse-svg-path, ismobilejs, gifuct-js, js-binary-schema-parser, @xmldom/xmldom (via pixi.js) | | MIT | |
| tiny-lru (via pixi.js) | 11.4.7 | BSD-3-Clause | |
| @webgpu/types, @types/earcut (via pixi.js; types only) | | BSD-3-Clause, MIT | |
| obsidian | 1.16.0 | MIT | API types (dev) |
| esbuild | 0.28.2 | MIT | Bundler (dev) |
| typescript | 7.0.2 | Apache-2.0 | Type checking (dev) |
| @types/node | 26.6.11 | MIT | (dev) |

All are compatible with MIT. No GPL code was used. The plugin makes no network calls. The Azgaar repository was only read, for Q5.

## Not answered within the time box

- **A physical trackpad pinch** and how the zoom *feels* by hand. Pinch was tested with synthesized Ctrl+wheel events only.
- **The cause of the one remaining frame drop** at the first 2× crossing.
- **GPU time per frame**, measured on its own; frame intervals include it but don't separate it.
- **Other machines**: 120 Hz displays, macOS, Linux.
- **Label collision**; islands inside lakes (the painter's approach needs a third pass for them); **SVG with LOD** (not tried, since SVG was far off the target anyway).
- **An independent AI agent writing `.zyxm`** from the docs (A1, A2).
- **Overrides surviving regeneration** with stable IDs (ADR 6).
