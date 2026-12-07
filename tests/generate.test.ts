import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { buildGraph, neighbours } from "../src/engine/generate/graph.ts";
import { randomFor, hashString } from "../src/engine/generate/random.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";
import { SEA_LEVEL, parseTemplate } from "../src/engine/generate/heightmap.ts";

const TM = path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps");
const load = (f: string) => buildModel(parse(fs.readFileSync(path.join(TM, f), "utf8")).doc);
const digest = (g: ReturnType<typeof generate>) => hashString(JSON.stringify({ h: Array.from(g.h, (v) => Math.round(v * 1000)), f: g.features.map((f) => [f.id, f.points.map((v) => Math.round(v * 100))]), filled: [...g.filled].map(([k, v]) => [k, v.length]) }));

test("cell graph: every cell has neighbours and a closed polygon; neighbours are symmetric", () => {
  const g = buildGraph(1000, 500, 2000, randomFor(1, "graph"));
  assert.ok(g.n > 1800 && g.n < 2200);
  for (let i = 0; i < g.n; i++) {
    const nb = neighbours(g, i); assert.ok(nb.length >= (g.border[i] ? 2 : 3), `cell ${i} has ${nb.length} neighbours`);
    for (const q of nb) assert.ok(Array.from(neighbours(g, q)).includes(i), `${i}-${q} not symmetric`);
    assert.ok(g.cellStart[i + 1] - g.cellStart[i] >= 3);
  }
});

test("the same seed and file always give the same map (determinism)", () => {
  const m = load("Intent/intent-world.zyxm");
  assert.equal(digest(generate(m)), digest(generate(m)));
  const other = { ...m, seed: m.seed + 1 };
  assert.notEqual(digest(generate(m)), digest(generate(other)));
});

test("one step's randomness does not depend on another's", () => {
  const a = randomFor(42, "terrain"), b = randomFor(42, "terrain"), c = randomFor(42, "rivers");
  const xs = [a(), a(), a()]; assert.deepEqual(xs, [b(), b(), b()]); assert.notDeepEqual(xs, [c(), c(), c()]);
});

test("intent world: every requested landmass gets its own land; extra islands are generated", () => {
  const m = load("Intent/intent-world.zyxm");
  const g = generate(m);
  assert.deepEqual([...g.filled.keys()].sort(), ["aurelan", "embers", "varn"]);
  assert.ok(g.features.filter((f) => f.type === "landmass").length >= 2, "generate landmass(count=2)");
  const mm = withGenerated(m, g);
  assert.equal(mm.features.find((f) => f.id === "aurelan")!.kind, "area");
  assert.ok(g.features.every((f) => f.id.startsWith("generated.")));
});

test("intent world: the crescent opens to the east", () => {
  const m = load("Intent/intent-world.zyxm"); const g = generate(m);
  const ring = g.filled.get("aurelan")!;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
  const cy = (y0 + y1) / 2;
  assert.ok(pointInPolygon(x0 + (x1 - x0) * 0.12, cy, ring), "the west side is land");
  assert.ok(!pointInPolygon(x0 + (x1 - x0) * 0.75, cy, ring), "the east side is open");
});

test("thettana: drawn coasts are kept; no generated land, relief inside the drawn land", () => {
  const m = load("Thettana/thettana.zyxm"); const g = generate(m);
  assert.equal(g.features.filter((f) => f.type === "landmass").length, 0);
  assert.ok(g.terrain.height.length > 1000);
  const aurelan = m.features.find((f) => f.id === "aurelan")!;
  let inside = 0, land = 0;
  for (let i = 0; i < g.graph.n; i++) if (pointInPolygon(g.graph.x[i], g.graph.y[i], aurelan.points)) { inside++; if (g.h[i] >= SEA_LEVEL) land++; }
  assert.ok(land / inside > 0.97, `${land}/${inside} cells inside Aurelan are land`);
  // the Spine raised land along its line
  const spine = m.features.find((f) => f.id === "spine")!;
  let high = 0, n = 0;
  for (let i = 0; i < g.graph.n; i++) { const d = Math.min(...Array.from({ length: spine.points.length / 2 }, (_, k) => Math.hypot(g.graph.x[i] - spine.points[2 * k], g.graph.y[i] - spine.points[2 * k + 1]))); if (d < 15) { n++; if (g.h[i] > 55) high++; } }
  assert.ok(high / n > 0.5, `${high}/${n} cells along the Spine are high`);
});

test("generation of a world is well inside the 5 s target", () => {
  const m = load("Intent/intent-world.zyxm");
  const t0 = performance.now(); generate(m); const ms = performance.now() - t0;
  assert.ok(ms < 2000, `took ${ms.toFixed(0)} ms`);
});

test("template language: steps parse, unknown steps are refused", () => {
  assert.deepEqual(parseTemplate("Hill 1-2 80-90 40-60 30-50 12\nSmooth 2"), [{ op: "hill", count: [1, 2], height: [80, 90], x: [40, 60], y: [30, 50], radius: 12 }, { op: "smooth", times: 2 }]);
  assert.throws(() => parseTemplate("Volcano 1"), /Unknown heightmap step/);
});
