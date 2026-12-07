// Generation pipeline (ADR 0005): ordered steps, each with its own random function, reporting
// progress and timings. Input is the map model (authored features are fixed); output is generated
// features plus per-cell data for the renderers. Engine code: runs in Node and in a worker.
import type { Feature, MapModel, Terrain } from "../model/map.ts";
import { buildGraph, findCell, neighbours, type CellGraph } from "./graph.ts";
import { randomFor, between, type Random } from "./random.ts";
import { SEA_LEVEL, TEMPLATES, applySteps, parseTemplate, ridgeThrough } from "./heightmap.ts";
import { components, maskRings } from "./coast.ts";
import { pointInPolygon } from "../geometry/polygon.ts";
import { fbm } from "./noise.ts";

export const GENERATOR_VERSION = "zyx-gen 0.2.0";


export interface Generated {
  version: string;
  /** New features (section "generated") and authored features that got their geometry here (by id). */
  features: Feature[];
  filled: Map<string, number[]>;
  terrain: Terrain;
  timings: Record<string, number>;
  graph: CellGraph;
  h: Float32Array;
}

export interface GenerateOptions { cells?: number; onProgress?: (step: string, done: number, total: number) => void; }

const REGION: Record<string, [number, number]> = {
  north: [50, 22], south: [50, 78], east: [78, 50], west: [22, 50], center: [50, 50],
  northeast: [76, 24], northwest: [24, 24], southeast: [76, 76], southwest: [24, 76],
  equator: [50, 50], "far-north": [50, 8], "far-south": [50, 92],
};
const SIZE: Record<string, number> = { tiny: 3, small: 7, medium: 12, large: 17, huge: 24 };
const RANGE_HEIGHT: Record<string, number> = { low: 15, medium: 25, high: 35, towering: 48 };

/** Which template the intent asks for, from words in the intent lines. */
export function templateFor(m: MapModel, hasRequests: boolean): string {
  const text = m.intent.join(" ").toLowerCase();
  if (/archipelago|islands|isles/.test(text) && !/continent/.test(text)) return "archipelago";
  if (/pangea|supercontinent|one continent|single continent/.test(text)) return "pangea";
  if (hasRequests) return "ocean";
  return "continents";
}

function generateTerrain(m: MapModel, g: CellGraph, seed: number, rnd: Random, h: Float32Array) {
  const drawnLand = m.features.filter((f) => f.type === "landmass" && f.kind === "area" && f.section !== "generated");
  const drawnLakes = m.features.filter((f) => f.type === "sea" && f.kind === "area");
  const requests = m.features.filter((f) => f.type === "landmass" && f.kind === "none");
  const handDrawn = drawnLand.length > 0;
  // 1. base: a template, or plain sea around hand-drawn land
  if (!handDrawn) applySteps(g, h, parseTemplate(TEMPLATES[templateFor(m, requests.length > 0)]), rnd, seed);
  else h.fill(8);
  // 2. landmasses the file asks for but does not draw (G3, G7), and `generate landmass(count=...)`.
  // Each one is built on its own layer; a cell belongs to the layer that is highest there, and where
  // two owners meet a strait is cut, so separately requested lands stay separate.
  const seeds = new Map<string, number>();
  const X = (p: number) => (p / 100) * g.width, Y = (p: number) => (p / 100) * g.height;
  const aspect = g.width / g.height; // 1 % of the width is `aspect` % of the height
  type Req = { id: string | null; shape: string; region?: string; size: string };
  const reqs: Req[] = requests.map((f) => ({ id: f.id, shape: f.attrs.shape ?? "round", region: f.attrs.region, size: f.attrs.size ?? "medium" }));
  for (const gl of m.generate.filter((x) => x.type === "landmass")) {
    const count = Math.max(0, Math.min(50, Number(gl.attrs.count ?? 1)));
    for (let k = 0; k < count; k++) reqs.push({ id: null, shape: gl.attrs.shape ?? "round", region: gl.attrs.region, size: gl.attrs.size ?? "small" });
  }
  const centres: [number, number, number][] = [];
  const layers = reqs.map((q) => {
    const layer = new Float32Array(g.n);
    const r = SIZE[q.size] ?? 12;
    let [cx, cy] = REGION[q.region ?? ""] ?? [NaN, NaN];
    if (q.region === "north" || q.region === "far-north") cy = Math.max(cy, 6 + r * aspect * 0.5); // keep big northern land on the map
    if (Number.isNaN(cx)) { // no region: somewhere clear of the land placed so far
      let best: [number, number] = [50, 50], bestD = -1;
      for (let t = 0; t < 24; t++) {
        const x = between(rnd, 12, 88), y = between(rnd, 15, 85);
        const d = Math.min(...centres.map(([px, py, pr]) => Math.hypot(x - px, (y - py) / aspect) - pr), 1e9);
        if (d > bestD) { bestD = d; best = [x, y]; }
      }
      [cx, cy] = best;
    }
    centres.push([cx, cy, r]);
    const hills: [number, number, number, number][] = []; // x %, y %, height, radius % of width
    if (q.shape === "crescent") {
      const rr = r * 0.7, ry = rr * aspect * 0.8; // keep the whole arc inside the map, near its region
      cy = Math.max(6 + ry, Math.min(94 - ry, cy));
      for (let a2 = 40; a2 <= 320; a2 += 12) { const t2 = (a2 * Math.PI) / 180; const w = Math.sin(((a2 - 40) / 280) * Math.PI); hills.push([cx + rr * Math.cos(t2), cy + ry * Math.sin(t2), 30 + 12 * w, r * (0.07 + 0.09 * w)]); }
    } else if (q.shape === "long") {
      for (let k = -3; k <= 3; k++) hills.push([cx + k * r * 0.4, cy + between(rnd, -1.5, 1.5), 34, r * 0.28]);
    } else if (q.shape === "archipelago") {
      for (let k = 0; k < 9; k++) hills.push([cx + between(rnd, -r * 1.3, r * 1.3), cy + between(rnd, -r, r), 30, r * between(rnd, 0.07, 0.14)]);
    } else {
      hills.push([cx, cy, 45, r * 0.7]);
      for (let k = 0; k < 4; k++) hills.push([cx + between(rnd, -r / 2, r / 2), cy + between(rnd, -r / 2, r / 2) * aspect, 30, r * 0.35]);
    }
    for (const [x, y, height, rad] of hills) applySteps(g, layer, [{ op: "hill", count: [1, 1], height: [height, height * 1.1], x: [x, x], y: [y, y], radius: rad }], rnd, seed);
    return layer;
  });
  const owner = new Int16Array(g.n).fill(-1);
  for (let i = 0; i < g.n; i++) {
    let best = 0;
    for (let k = 0; k < layers.length; k++) if (layers[k][i] > best) { best = layers[k][i]; owner[i] = k; }
    h[i] = Math.min(100, h[i] + best);
  }
  for (let i = 0; i < g.n; i++) {
    if (owner[i] < 0 || h[i] < SEA_LEVEL) continue;
    for (const q of neighbours(g, i)) {
      if (owner[q] >= 0 && owner[q] !== owner[i] && h[q] >= SEA_LEVEL && layers[owner[i]][i] <= layers[owner[q]][q]) { h[i] = SEA_LEVEL - 1; break; }
    }
  }
  reqs.forEach((q, k) => { // the request's seed: its strongest cell
    if (!q.id) return; let best = -1, bv = 0;
    for (let i = 0; i < g.n; i++) if (owner[i] === k && layers[k][i] > bv && h[i] >= SEA_LEVEL) { bv = layers[k][i]; best = i; }
    if (best >= 0) seeds.set(q.id, best);
  });
  // 3. hand-drawn land and lakes are fixed (ADR 0005): land inside, a moat of sea around generated land
  const inside = new Uint8Array(g.n);
  if (handDrawn) {
    for (let i = 0; i < g.n; i++) {
      for (const f of drawnLand) if (pointInPolygon(g.x[i], g.y[i], f.points)) { inside[i] = 1; break; }
      if (inside[i]) h[i] = Math.max(h[i], SEA_LEVEL + 3 + 16 * fbm((g.x[i] / g.width) * 7, (g.y[i] / g.height) * 3.5, seed + 7, 4));
    }
    // a moat: generated land never touches drawn land
    const near = new Uint8Array(g.n);
    for (let i = 0; i < g.n; i++) if (inside[i]) for (let k = g.nbrStart[i]; k < g.nbrStart[i + 1]; k++) near[g.nbr[k]] = 1;
    for (let pass = 0; pass < 1; pass++) { const n2 = near.slice(); for (let i = 0; i < g.n; i++) if (n2[i]) for (let k = g.nbrStart[i]; k < g.nbrStart[i + 1]; k++) near[g.nbr[k]] = 1; }
    for (let i = 0; i < g.n; i++) if (near[i] && !inside[i]) h[i] = Math.min(h[i], SEA_LEVEL - 2);
  }
  // 4. hand-drawn mountain ranges raise ridges
  for (const f of m.features.filter((x) => x.type === "mountain-range" && x.kind === "line")) {
    const p = f.points; const height = RANGE_HEIGHT[f.attrs.height ?? "medium"] ?? 35;
    const cellsOnLine: number[] = []; for (let k = 0; k + 1 < p.length; k += 2) { const c = findCell(g, p[k], p[k + 1]); if (cellsOnLine.at(-1) !== c) cellsOnLine.push(c); }
    ridgeThrough(g, h, cellsOnLine, height, rnd);
    if (handDrawn) for (let i = 0; i < g.n; i++) if (!inside[i]) h[i] = Math.min(h[i], SEA_LEVEL - 2); // ridges stay on drawn land
  }
  for (const f of drawnLakes) for (let i = 0; i < g.n; i++) if (pointInPolygon(g.x[i], g.y[i], f.points)) h[i] = Math.min(h[i], SEA_LEVEL - 3);
  return { inside, seeds, handDrawn };
}

export function generate(m: MapModel, opts: GenerateOptions = {}): Generated {
  const timings: Record<string, number> = {};
  const steps = ["graph", "terrain", "coasts", "relief"];
  let t = performance.now();
  const lap = (name: string, i: number) => { const now = performance.now(); timings[name] = now - t; t = now; opts.onProgress?.(name, i + 1, steps.length); };
  const seed = m.seed;
  const cells = opts.cells ?? (m.level === "world" ? 10000 : m.level === "region" ? 8000 : 4000);
  const g = buildGraph(m.width, m.height, cells, randomFor(seed, "graph"));
  lap("graph", 0);
  const h = new Float32Array(g.n);
  const { inside, seeds, handDrawn } = generateTerrain(m, g, seed, randomFor(seed, "terrain"), h);
  for (let i = 0; i < g.n; i++) if (g.border[i] && !inside[i]) h[i] = Math.min(h[i], SEA_LEVEL - 5); // no land at the map edge
  lap("terrain", 1);
  // coasts: generated land (not drawn), with enclosed water filled; lakes separately
  const water = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) water[i] = h[i] < SEA_LEVEL ? 1 : 0;
  const wc = components(g, water);
  const ocean = new Uint8Array(wc.count); for (let i = 0; i < g.n; i++) if (water[i] && g.border[i]) ocean[wc.id[i]] = 1;
  const genLand = new Uint8Array(g.n); const lake = new Uint8Array(g.n);
  for (let i = 0; i < g.n; i++) {
    if (inside[i]) continue;
    if (!water[i]) genLand[i] = 1;
    else if (!ocean[wc.id[i]]) { genLand[i] = 1; lake[i] = 1; } // enclosed water: part of the land outline, drawn as a lake
  }
  const features: Feature[] = []; const filled = new Map<string, number[]>();
  const lc = components(g, genLand);
  const compOfRequest = new Map<number, string>();
  for (const [id, cell] of seeds) if (genLand[cell]) compOfRequest.set(lc.id[cell], id);
  for (let k = 0; k < lc.count; k++) {
    const mask = new Uint8Array(g.n); let first = -1;
    for (let i = 0; i < g.n; i++) if (lc.id[i] === k) { mask[i] = 1; if (first < 0) first = i; }
    const rings = maskRings(g, mask);
    if (!rings.length) continue;
    rings.sort((a, b) => b.length - a.length);
    const req = compOfRequest.get(k);
    if (req) { filled.set(req, rings[0]); continue; }
    features.push(genFeature("landmass", features.filter((f) => f.type === "landmass").length + 1, rings[0], { size: rings[0].length > 400 ? "large" : "small" }));
  }
  const lakeComp = components(g, lake);
  for (let k = 0; k < lakeComp.count; k++) {
    const mask = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) if (lakeComp.id[i] === k) mask[i] = 1;
    const rings = maskRings(g, mask, 2); if (!rings.length) continue;
    features.push(genFeature("sea", features.filter((f) => f.type === "sea").length + 1, rings[0], { kind: "lake" }));
  }
  lap("coasts", 2);
  // relief: every land cell (drawn or generated), for shading
  const starts: number[] = [0]; const polys: number[] = []; const height: number[] = [];
  for (let i = 0; i < g.n; i++) {
    if (h[i] < SEA_LEVEL) continue;
    for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) polys.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
    starts.push(polys.length); height.push(h[i]);
  }
  lap("relief", 3);
  const spacing = g.spacing;
  void handDrawn;
  return { version: GENERATOR_VERSION, features, filled, terrain: { starts: Int32Array.from(starts), polys: Float32Array.from(polys), height: Float32Array.from(height), spacing }, timings, graph: g, h };
}

function genFeature(type: string, n: number, points: number[], attrs: Record<string, string>): Feature {
  return { id: `generated.${type}.${n}`, type, label: "", section: "generated", layer: null, kind: "area", points, rank: type === "landmass" ? 1 : 3, hidden: false, attrs, line: 0 };
}

/** The model with generated content merged in: requested features get their geometry, new ones are added. */
export function withGenerated(m: MapModel, gen: Generated): MapModel {
  const features = m.features.map((f) => (gen.filled.has(f.id) ? { ...f, kind: "area" as const, points: gen.filled.get(f.id)! } : f));
  return { ...m, features: [...features, ...gen.features], terrain: gen.terrain };
}
