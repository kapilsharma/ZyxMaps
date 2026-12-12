import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { labelPoint } from "../src/engine/model/map.ts";
import { buildGraph, neighbours } from "../src/engine/generate/graph.ts";
import { randomFor, hashString } from "../src/engine/generate/random.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";
import { SEA_LEVEL, parseTemplate } from "../src/engine/generate/heightmap.ts";

const TM = path.resolve(import.meta.dirname, "fixtures/TestMaps");
const load = (f: string) => buildModel(parse(fs.readFileSync(path.join(TM, f), "utf8")).doc);
const digest = (g: ReturnType<typeof generate>) => hashString(JSON.stringify({ h: Array.from(g.h, (v) => Math.round(v * 1000)), f: g.features.map((f) => [f.id, f.points.map((v) => Math.round(v * 100))]), filled: [...g.filled].map(([k, v]) => [k, v.points.length]) }));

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
  for (const id of ["aurelan", "embers", "varn"]) assert.equal(g.filled.get(id)?.kind, "area", `${id} has land`);
  assert.ok(g.features.filter((f) => f.type === "landmass").length >= 2, "generate landmass(count=2)");
  const mm = withGenerated(m, g);
  assert.equal(mm.features.find((f) => f.id === "aurelan")!.kind, "area");
  assert.ok(g.features.every((f) => f.id.startsWith("generated.")));
});

test("intent world: the crescent opens to the east", () => {
  const m = load("Intent/intent-world.zyxm"); const g = generate(m);
  const ring = g.filled.get("aurelan")!.points;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
  const cy = (y0 + y1) / 2;
  assert.ok(pointInPolygon(x0 + (x1 - x0) * 0.12, cy, ring), "the west side is land");
  assert.ok(!pointInPolygon(x0 + (x1 - x0) * 0.75, cy, ring), "the east side is open");
});

test("thettana: drawn coasts are kept; no generated land, relief inside the drawn land", () => {
  const m = load("Handmade/thettana.zyxm"); const g = generate(m);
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

test("rivers run downhill and end at the sea, a lake or another river", () => {
  for (const f of ["Intent/intent-world.zyxm", "Handmade/thettana.zyxm"]) {
    const g = generate(load(f));
    assert.ok(g.water.rivers.length >= 5, `${f}: ${g.water.rivers.length} rivers`);
    for (const r of g.water.rivers) {
      for (let k = 1; k < r.cells.length - 1; k++) assert.ok(g.water.filled[r.cells[k]] <= g.water.filled[r.cells[k - 1]] + 1e-6, `${f}: river climbs at ${r.cells[k]}`);
      const last = r.cells[r.cells.length - 1];
      if (r.mouth === "sea") assert.ok(g.h[last] < SEA_LEVEL, `${f}: mouth cell is not water`);
      if (r.mouth === "lake") assert.equal(g.water.lake[last], 1);
      assert.ok(r.widths.every((w, k) => k === 0 || w >= r.widths[k - 1] - 1e-9), `${f}: river gets narrower downstream`);
    }
  }
});

test("intent world: the range and the named river asked for by name get geometry", () => {
  const m = load("Intent/intent-world.zyxm"); const g = generate(m);
  const spine = g.filled.get("spine")!, river = g.filled.get("silverrun")!, aurelan = g.filled.get("aurelan")!;
  assert.equal(spine.kind, "line"); assert.equal(river.kind, "line");
  let inside = 0; for (let i = 0; i < spine.points.length; i += 2) if (pointInPolygon(spine.points[i], spine.points[i + 1], aurelan.points)) inside++;
  assert.ok(inside / (spine.points.length / 2) > 0.9, "the Spine runs over Aurelan");
  assert.ok(river.widths && river.widths.length === river.points.length / 2);
});

test("climate: colder towards the poles and up high; rain falls on land", async () => {
  const { climate } = await import("../src/engine/generate/climate.ts");
  const g = buildGraph(1000, 500, 2000, randomFor(3, "graph"));
  const flat = new Float32Array(g.n).fill(30), high = new Float32Array(g.n).fill(80);
  const a = climate(g, flat), b = climate(g, high);
  let north = 0, eq = 0;
  for (let i = 0; i < g.n; i++) { if (Math.abs(a.lat[i]) > 65) north = Math.min(north, a.temp[i]); if (Math.abs(a.lat[i]) < 3) eq = Math.max(eq, a.temp[i]); }
  assert.ok(eq > 20 && north < 0, `equator ${eq}, far north ${north}`);
  assert.ok(b.temp[0] < a.temp[0] - 20, "mountains are colder");
  assert.ok(a.prec.every((p) => p >= 0));
});

test("thettana: hand-drawn rivers are kept; generated ones join them instead of doubling them", () => {
  const m = load("Handmade/thettana.zyxm"); const g = generate(m);
  assert.ok(!g.filled.has("silverrun"), "a drawn river keeps its own points");
  assert.ok(g.water.rivers.every((r) => r.mouth !== "lake" || g.water.lake[r.cells.at(-1)!]));
});

test("biomes follow climate: cold is tundra or ice, hot and wet is rainforest, hot and dry is desert", async () => {
  const { biomeFor, BIOME } = await import("../src/engine/generate/biomes.ts");
  assert.equal(biomeFor(-15, 1, 30), BIOME.glacier);
  assert.equal(biomeFor(-5, 1, 30), BIOME.tundra);
  assert.equal(biomeFor(4, 0.6, 30), BIOME.taiga);
  assert.equal(biomeFor(12, 0.6, 30), BIOME["temperate-forest"]);
  assert.equal(biomeFor(25, 1.5, 25), BIOME.rainforest);
  assert.equal(biomeFor(25, 0.05, 25), BIOME["hot-desert"]);
  assert.equal(biomeFor(3, 0.6, 80), BIOME.alpine);
});

test("thettana: the far south is cold, hand-drawn Greywood keeps its kind, forests do not overlap it", async () => {
  const { BIOME, BIOMES } = await import("../src/engine/generate/biomes.ts");
  const m = load("Handmade/thettana.zyxm"); const g = generate(m);
  const varn = m.features.find((f) => f.id === "varn")!; let cold = 0, n = 0;
  for (let i = 0; i < g.graph.n; i++) if (g.h[i] >= SEA_LEVEL && pointInPolygon(g.graph.x[i], g.graph.y[i], varn.points)) { n++; if ([BIOME.tundra, BIOME.glacier, BIOME.taiga, BIOME["cold-steppe"]].includes(g.biomes.biome[i])) cold++; }
  assert.ok(cold / n > 0.8, `${cold}/${n} of Varn is cold`);
  const grey = m.features.find((f) => f.id === "greywood")!;
  for (let i = 0; i < g.graph.n; i++) if (g.h[i] >= SEA_LEVEL && pointInPolygon(g.graph.x[i], g.graph.y[i], grey.points)) assert.equal(BIOMES[g.biomes.biome[i]].key, "taiga");
  const forests = g.features.filter((f) => f.type === "forest");
  assert.ok(forests.length >= 3 && forests.length <= 12, `${forests.length} forests (generate forest(count=12))`);
});

test("intent world: the forest asked for by name is a conifer forest on Aurelan", () => {
  const m = load("Intent/intent-world.zyxm"); const g = generate(m);
  const deep = g.filled.get("deepwood")!, aurelan = g.filled.get("aurelan")!;
  assert.equal(deep.kind, "area");
  let inside = 0; for (let i = 0; i < deep.points.length; i += 2) if (pointInPolygon(deep.points[i], deep.points[i + 1], aurelan.points)) inside++;
  assert.ok(inside / (deep.points.length / 2) > 0.8);
  const nf = g.features.filter((f) => f.type === "forest").length;
  assert.ok(nf >= 4 && nf <= 8, `${nf} forests; generate forest(count=8) is a maximum`);
});

test("names: every feature the file does not name gets a unique name in its culture's sound", async () => {
  const { SOUNDS } = await import("../src/engine/generate/names.ts");
  for (const f of ["Intent/intent-world.zyxm", "Handmade/thettana.zyxm"]) {
    const m = load(f); const mm = withGenerated(m, generate(m));
    const unnamed = mm.features.filter((x) => !x.label && x.kind !== "none" && !["settlement", "marker", "label", "road", "building", "district", "wall", "route"].includes(x.type));
    assert.deepEqual(unnamed.map((x) => x.id), [], `${f}: features left without a name`);
    const given = [...generate(m).names.values()].map((v) => v.name);
    assert.equal(new Set(given).size, given.length, `${f}: a generated name is used twice`);
    const inFile = new Set(m.features.map((x) => x.label).filter(Boolean));
    assert.ok(given.every((x) => !inFile.has(x)), `${f}: a generated name repeats a name in the file`);
    for (const x of mm.features.filter((y) => y.attrs.culture)) {
      const letters = new Set(SOUNDS.find((s) => s.key === x.attrs.culture)!.corpus.join(""));
      const word = x.label.replace(/^(the |Lake |Sea of |Isle of )/, "").replace(/ (Wood|Forest|Woods|Mountains|Range|Peaks|River|Lake|Mere|Sea|Bay|Isle)$/, "").toLowerCase();
      for (const ch of word) assert.ok(letters.has(ch), `${f}: "${x.label}" uses "${ch}", not in the ${x.attrs.culture} sound`);
    }
  }
});

test("cultures cover all land, and names are deterministic", () => {
  const m = load("Handmade/thettana.zyxm"); const a = generate(m), b = generate(m);
  for (let i = 0; i < a.graph.n; i++) if (a.h[i] >= SEA_LEVEL) assert.ok(a.cultures.of[i] >= 0, `land cell ${i} has no culture`);
  assert.deepEqual([...a.names], [...b.names]);
});

test("generated names stay editable: overrides apply to generated features (G6)", () => {
  const text = fs.readFileSync(path.join(TM, "Intent/intent-world.zyxm"), "utf8") + "\noverrides:\n  edit generated.forest.1(name=\"Old Wood\")\n  delete generated.river.2\n"; // by id alone (no at=)
  const m = buildModel(parse(text).doc); const mm = withGenerated(m, generate(m));
  assert.equal(mm.features.find((f) => f.id === "generated.forest.1")!.label, "Old Wood");
  assert.equal(mm.features.find((f) => f.id === "generated.river.2"), undefined);
  assert.ok(mm.features.find((f) => f.id === "generated.river.1"));
});

test("settlements: on land, spaced apart, named ones at their hints", async () => {
  const { findCell, neighbours: nb } = await import("../src/engine/generate/graph.ts");
  const m = load("Intent/intent-world.zyxm"); const g = generate(m); const mm = withGenerated(m, g);
  const st = mm.features.filter((f) => f.type === "settlement" && f.kind === "point");
  assert.ok(st.length >= 40, `${st.length} settlements`);
  const cells = st.map((f) => findCell(g.graph, f.points[0], f.points[1]));
  for (const c of cells) assert.ok(g.h[c] >= SEA_LEVEL && !g.water.lake[c], "a settlement in the water");
  for (let a = 0; a < cells.length; a++) for (let b = a + 1; b < cells.length; b++) assert.notEqual(cells[a], cells[b], "two settlements in one cell");
  const zyx = cells[st.findIndex((f) => f.id === "zyx")];
  assert.ok([...nb(g.graph, zyx)].some((q) => g.h[q] < SEA_LEVEL), "Zyx (place=river-mouth) is on the coast");
  const harrow = cells[st.findIndex((f) => f.id === "harrow")];
  assert.ok([...nb(g.graph, harrow)].some((q) => g.water.lake[q]), "Harrow (place=lake-shore) is next to a lake");
  assert.equal(st.filter((f) => f.attrs.kind === "village").length, 30, "generate settlement(count=30, kind=village)");
  assert.ok(st.filter((f) => f.attrs.kind === "capital").length >= 3, "default capitals (one per culture)");
  assert.ok(st.every((f) => f.label), "every settlement has a name");
});

test("roads: on land, and the named road joins its two settlements", async () => {
  const { findCell } = await import("../src/engine/generate/graph.ts");
  const m = load("Intent/intent-world.zyxm"); const g = generate(m); const mm = withGenerated(m, g);
  const road = mm.features.find((f) => f.id === "kings_road")!;
  assert.equal(road.kind, "line");
  const at = (id: string) => mm.features.find((f) => f.id === id)!.points;
  const [zx, zy] = at("zyx"), [hx, hy] = at("harrow"); const p = road.points;
  assert.ok(Math.hypot(p[0] - zx, p[1] - zy) < g.graph.spacing, "starts at Zyx");
  assert.ok(Math.hypot(p[p.length - 2] - hx, p[p.length - 1] - hy) < g.graph.spacing, "ends at Harrow");
  for (const r of mm.features.filter((f) => f.type === "road" && f.kind === "line"))
    for (let i = 0; i < r.points.length; i += 2) {
      const x = r.points[i], y = r.points[i + 1]; let near = Infinity;
      for (let c = 0; c < g.graph.n; c++) if (g.h[c] >= SEA_LEVEL) near = Math.min(near, Math.hypot(g.graph.x[c] - x, g.graph.y[c] - y));
      assert.ok(near < g.graph.spacing * 0.75, `${r.id} runs through the sea at ${x.toFixed(0)},${y.toFixed(0)}`);
    }
});

test("thettana: hand-placed settlements stay; villages from the generate line; the unnamed port is placed and named", () => {
  const m = load("Handmade/thettana.zyxm"); const mm = withGenerated(m, generate(m));
  const aurel = mm.features.find((f) => f.id === "aurel")!; assert.deepEqual(aurel.points, m.features.find((f) => f.id === "aurel")!.points);
  assert.equal(mm.features.filter((f) => f.type === "settlement" && f.attrs.kind === "village").length, 60);
  const port = mm.features.find((f) => f.id === "vell_port")!; assert.equal(port.kind, "point"); assert.ok(port.label);
});

test("cache: a result survives serialisation, and the key follows the text and the generator version", async () => {
  const { toResult, serializeResult, deserializeResult, cacheKey } = await import("../src/engine/generate/result.ts");
  const { GENERATOR_VERSION } = await import("../src/engine/generate/pipeline.ts");
  const m = load("Handmade/thettana.zyxm"); const r = toResult(generate(m));
  const back = deserializeResult(serializeResult(r), GENERATOR_VERSION)!;
  const a = withGenerated(m, r), b = withGenerated(m, back);
  assert.deepEqual(b.features.map((f) => [f.id, f.label, f.points.length]), a.features.map((f) => [f.id, f.label, f.points.length]));
  assert.equal(back.terrain.height.length, r.terrain.height.length);
  assert.equal(deserializeResult(serializeResult(r), "zyx-gen 9.9.9"), null, "another generator version is not used");
  assert.equal(deserializeResult("not json", GENERATOR_VERSION), null);
  assert.notEqual(cacheKey("a", "v1"), cacheKey("b", "v1")); assert.notEqual(cacheKey("a", "v1"), cacheKey("a", "v2"));
});

test("overrides re-attach by at= when ids shift, and orphans are reported, never dropped (ADR 0006)", () => {
  const base = fs.readFileSync(path.join(TM, "Intent/intent-world.zyxm"), "utf8");
  const m0 = load("Intent/intent-world.zyxm"); const g0 = withGenerated(m0, generate(m0));
  const forest = g0.features.find((f) => f.id === "generated.forest.2")!;
  const [x, y] = labelPoint(forest)!;
  // the override names the wrong id, but its at= is inside forest 2
  const text = base + `\noverrides:\n  edit generated.forest.1(at="${x.toFixed(1)},${y.toFixed(1)}", name="Old Wood")\n  edit generated.forest.99(at="5,5", name="Nowhere Wood")\n`;
  const m = buildModel(parse(text).doc); const mm = withGenerated(m, generate(m));
  assert.equal(mm.features.find((f) => f.label === "Old Wood")!.id, "generated.forest.2", "re-attached to the forest at its at=");
  assert.deepEqual(mm.orphanOverrides!.map((o) => o.name), ["generated.forest.99"]);
});

test("worker: runGeneration reports progress for every step, then the result", async () => {
  const { runGeneration } = await import("../src/worker/run.ts");
  const msgs: { type: string; step?: string }[] = [];
  runGeneration({ id: 1, model: load("Intent/intent-world.zyxm") }, (m) => msgs.push(m));
  const steps = msgs.filter((m) => m.type === "progress").map((m) => m.step);
  assert.deepEqual(steps, ["graph", "terrain", "coasts", "ranges", "climate", "rivers", "biomes", "settlements", "roads", "names", "relief"]);
  assert.equal(msgs.at(-1)!.type, "done");
});

// observed while walking the tutorial (2026-12-08): "the islands are mostly circular, and nearly equal"
test("generated islands differ in size and are not round", () => {
  const world = (seed: number) => `---\nzyxm: 0.1\nname: Isles\nlevel: world\nseed: ${seed}\nsize: 4096 x 2048\n---\nterrain is layer():\n  heartland is landmass(name="Heart", size=large, region=north)\n  generate landmass(count=6)\n`; // as a new project starts
  for (const seed of [3, 48213]) {
    const m = buildModel(parse(world(seed)).doc); const mm = withGenerated(m, generate(m));
    const isles = mm.features.filter((f) => f.type === "landmass" && f.section === "generated");
    assert.ok(isles.length >= 4, `${isles.length} islands`);
    const area = (p: number[]) => { let a = 0; for (let k = 0; k < p.length; k += 2) { const j = (k + 2) % p.length; a += p[k] * p[j + 1] - p[j] * p[k + 1]; } return Math.abs(a) / 2; };
    const areas = isles.map((f) => area(f.points)).sort((a, b) => a - b);
    assert.ok(areas[areas.length - 1] > 2.5 * areas[0], `sizes vary (seed ${seed}): ${areas.map(Math.round).join(", ")}`);
    // elongation: the ratio of the outline's principal axes (1 for a circle)
    const stretch = (p: number[]) => {
      const n = p.length / 2; let mx = 0, my = 0; for (let k = 0; k < p.length; k += 2) { mx += p[k] / n; my += p[k + 1] / n; }
      let xx = 0, yy = 0, xy = 0; for (let k = 0; k < p.length; k += 2) { const dx = p[k] - mx, dy = p[k + 1] - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
      const tr = xx + yy, det = xx * yy - xy * xy, d = Math.sqrt(Math.max(0, tr * tr / 4 - det));
      return Math.sqrt((tr / 2 + d) / Math.max(1e-9, tr / 2 - d));
    };
    // before (round islands) the mean was 1.08–1.12; now about 1.25–1.55
    const s = isles.map((f) => stretch(f.points)), mean = s.reduce((x, y) => x + y, 0) / s.length;
    assert.ok(mean > 1.2, `islands are longer than wide on the whole (seed ${seed}): ${s.map((x) => x.toFixed(2)).join(", ")}`);
  }
});

test("a town asked for on a lake shore gets a lake, whatever the seed", async () => {
  const { findCell, neighbours: nb } = await import("../src/engine/generate/graph.ts");
  const text = fs.readFileSync(path.join(TM, "Intent/intent-world.zyxm"), "utf8");
  for (const seed of [5, 9, 17]) {
    const m = buildModel(parse(text.replace(/^seed: \d+/m, `seed: ${seed}`)).doc); const g = generate(m); const mm = withGenerated(m, g);
    const h = mm.features.find((f) => f.id === "harrow")!; const c = findCell(g.graph, h.points[0], h.points[1]);
    assert.ok([...nb(g.graph, c)].some((q) => g.water.lake[q]), `Harrow is next to a lake (seed ${seed})`);
  }
});
