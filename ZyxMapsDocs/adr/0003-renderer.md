# ADR 0003: Renderer: WebGL through PixiJS for editing

Status: Accepted · Dec 7, 2026

## Context

Panning and zooming must stay smooth with a full Thettana map open (Z1). The spike compared SVG, Canvas 2D and WebGL (PixiJS 8) inside Obsidian. The test world had 200k coastline vertices, 500 rivers, 5k markers and 1k labels ([findings, Q1 and Q2](../spike/findings.md#q1-renderer)). Measured on an Intel Iris Xe laptop at 60 Hz:

| Renderer | Frame median | Frame p95 |
| --- | --- | --- |
| SVG | 166 ms | 283–350 ms |
| Canvas 2D | 100 ms | 283–300 ms |
| Canvas 2D with level of detail | 50–67 ms | 100–133 ms |
| PixiJS | 16.7 ms | 16.8–18.2 ms |
| PixiJS with level of detail and prewarmed bands | 16.7 ms | 16.9 ms |

SVG and Canvas are limited by rasterizing large paths on every frame, not by JavaScript.

The spike also found three traps in PixiJS:

- Dynamic bitmap fonts grew the GPU process to 3.7 GB.
- Holes cut with `cut()` produced slivers across the sea.
- Geometry was triangulated lazily, which caused 50–250 ms hitches the first time each zoom level appeared.

## Decision

Two paths, both drawn from the same engine model:

- **Interactive:** WebGL through PixiJS, for speed in the editor.
- **Headless:** an SVG renderer in the engine, for export and for AI agents. An agent that writes a `.zyxm` file can run `zyxm check` and `zyxm render --png` and look at the result without Obsidian, as with `zyxd preview`. That is what makes generation by AI quick to iterate.

1. **The editor view renders with WebGL through PixiJS 8** (MIT). SVG is produced separately from the model by the engine, for export (E1) and for the command line (A4). PNG export renders off screen (E2).
2. **Renderer interface.** The plugin talks to a small renderer interface: mount, resize, set camera, set layers, hit-test, read pixels. No Pixi type leaks into `src/engine/`. A second backend, for example Canvas for small embeds (O2), stays possible.
3. **Level of detail**:
   - Geometry is simplified in bands that start at 1×, 2×, 4×, 8× and 16× zoom (Douglas–Peucker to 0.5 screen px, with features under 1 px dropped).
   - Markers and labels belong to priority tiers set by `rank`. Each tier fades in or out over 200 ms when its zoom threshold is crossed.
   - Labels keep a constant screen size, growing at most to 1.35× when zoomed in. Label collision (hiding lower-ranked labels that overlap) is added in M1 as a Should.
4. **No main-thread geometry building during interaction.**
   - Simplification and triangulation run in a Web Worker, which returns vertex buffers.
   - Bands not yet on screen are uploaded during idle time after the first frame.
   - Child maps are prepared the same way while they approach ([ADR 0001](0001-zoom-model.md)).
5. **Rules learned in the spike:**
   - Label fonts are installed once (`BitmapFont.install`). Never create fonts per style.
   - Lakes and other holes are painted over the land, painter's order, rather than cut. The engine provides clean polygons, with no self-intersections and no rings touching at a point.
   - Only the Pixi modules that are used are imported, to keep the plugin bundle small (1.8 MB in the spike).
6. **Performance target, checked in CI-like local runs.** Every milestone re-runs the spike harness (`spike/bench/`, moved to `tools/bench/` in M1) against a sandboxed Obsidian. The target: p95 frame ≤ 16.7 ms and no frame over 33 ms on the scripted pan/zoom path over the synthetic world, on the reference laptop.

## Consequences

- The map stays smooth at Thettana scale with room to spare: 4.5–5 ms of JavaScript per frame with level of detail.
- A renderer abstraction, a worker and a GPU dependency add complexity compared with SVG in the DOM.
- WebGL needs a working GPU context. If WebGL is unavailable, the view shows a clear message rather than a slow fallback. Desktop Obsidian has WebGL on every supported platform.
- Hit-testing for drawing tools (D7) cannot use the DOM, as it could with SVG. It runs on the model, using a spatial index in the engine.
- The numbers come from one Windows laptop at 60 Hz. They must be repeated on macOS and a 120 Hz display before M1 ends.

## Alternatives considered

- **SVG in the DOM:** simplest, and it would give export for free, but it is about 10 times slower than the target. Rejected for editing; kept for export.
- **Canvas 2D (with level of detail, or cached tiles):** level of detail alone halves frame time but stays 3–4 times over target. Cached raster tiles were not tried; they would add blur during zoom and rebuild cost, which is the work WebGL avoids. Rejected.
- **Raw WebGL or regl:** this would avoid the traps above, but means writing text, sprites, batching and an event layer ourselves. Rejected: PixiJS gives these, and its traps have known workarounds.
- **WebGPU:** not needed for this load, and less mature in Electron. Revisit later.
- **Choosing for speed of AI-written code:** PixiJS is widely used and well documented, so AI agents write correct code for it quickly. This favours it over a custom WebGL layer as well.

## Evidence

[findings, Q1](../spike/findings.md#q1-renderer) and [Q2](../spike/findings.md#q2-level-of-detail) · [data/q1-renderers.json](../spike/data/q1-renderers.json) · [data/q1q2-pixi-lakes-painted.json](../spike/data/q1q2-pixi-lakes-painted.json) · [data/q2-crossings-final.txt](../spike/data/q2-crossings-final.txt)
