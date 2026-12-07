// Generation pipeline (ADR 0005): ordered steps, each with its own random function, reporting
// progress and timings. Input is the map model (authored features are fixed); output is generated
// features plus per-cell data for the renderers. Engine code: runs in Node and in a worker.
import type { Feature, MapModel, Terrain } from "../model/map.ts";
import { buildGraph, findCell, neighbours, type CellGraph } from "./graph.ts";
import { randomFor, between, type Random } from "./random.ts";
import { SEA_LEVEL, TEMPLATES, applySteps, parseTemplate, ridgeThrough } from "./heightmap.ts";
import { components, maskRings } from "./coast.ts";
import { climate, type Climate } from "./climate.ts";
import { water as computeWater, type Water } from "./rivers.ts";
import { cultures as computeCultures, type Cultures } from "./cultures.ts";
import { NameChain, SOUNDS, featureName } from "./names.ts";
import { applyEdit, labelPoint } from "../model/map.ts";
import { biomes as computeBiomes, BIOMES, BIOME, FOREST_KIND, forestKindOf, type Biomes } from "./biomes.ts";
import { chaikinOpen, distanceToLine } from "../geometry/line.ts";
import { pointInPolygon } from "../geometry/polygon.ts";
import { fbm } from "./noise.ts";

export const GENERATOR_VERSION = "zyx-gen 0.2.0";


export interface Generated {
  version: string;
  /** New features (section "generated") and authored features that got their geometry here (by id). */
  features: Feature[];
  filled: Map<string, Filled>;
  terrain: Terrain;
  timings: Record<string, number>;
  graph: CellGraph;
  h: Float32Array;
  climate: Climate;
  water: Water;
  biomes: Biomes;
  cultures: Cultures;
  /** Names given to features the file does not name, by feature id (authored and generated). */
  names: Map<string, { name: string; culture: string }>;
}

/** Geometry made for an authored feature that had none (a landmass, range or river asked for by name). */
export interface Filled { kind: "area" | "line"; points: number[]; widths?: number[]; }

export interface GenerateOptions { cells?: number; onProgress?: (step: string, done: number, total: number) => void; }

const REGION: Record<string, [number, number]> = {
  north: [50, 22], south: [50, 78], east: [78, 50], west: [22, 50], center: [50, 50],
  northeast: [76, 24], northwest: [24, 24], southeast: [76, 76], southwest: [24, 76],
  equator: [50, 50], "far-north": [50, 8], "far-south": [50, 92],
};
const SIZE: Record<string, number> = { tiny: 3, small: 7, medium: 12, large: 17, huge: 24 };
export const RANGE_HEIGHT: Record<string, number> = { low: 15, medium: 25, high: 35, towering: 48 };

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
  const steps = ["graph", "terrain", "coasts", "ranges", "climate", "rivers", "biomes", "names", "relief"];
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
  const features: Feature[] = []; const filled = new Map<string, Filled>();
  const landCells = new Map<string, number[]>(); // land cells of each requested or drawn landmass, by feature id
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
    if (req) { filled.set(req, { kind: "area", points: rings[0] }); const cs: number[] = []; for (let i = 0; i < g.n; i++) if (mask[i] && !lake[i]) cs.push(i); landCells.set(req, cs); continue; }
    features.push(genFeature("landmass", features.filter((f) => f.type === "landmass").length + 1, rings[0], { size: rings[0].length > 400 ? "large" : "small" }));
  }
  const lakeComp = components(g, lake);
  for (let k = 0; k < lakeComp.count; k++) {
    const mask = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) if (lakeComp.id[i] === k) mask[i] = 1;
    const rings = maskRings(g, mask, 2); if (!rings.length) continue;
    features.push(genFeature("sea", features.filter((f) => f.type === "sea").length + 1, rings[0], { kind: "lake" }));
  }
  lap("coasts", 2);
  for (const f of m.features) if (f.type === "landmass" && f.kind === "area") { const cs: number[] = []; for (let i = 0; i < g.n; i++) if (inside[i] && pointInPolygon(g.x[i], g.y[i], f.points)) cs.push(i); landCells.set(f.id, cs); }

  // ranges asked for without points (`spine is mountain-range(on=aurelan)`): a ridge along the land, kept inland
  const rangeRnd = randomFor(seed, "ranges");
  for (const f of m.features.filter((x) => x.type === "mountain-range" && x.kind === "none")) {
    const cs = landCells.get(f.attrs.on ?? "") ?? largestLand(g, h); if (cs.length < 8) continue;
    const path = inlandPath(g, h, cs); if (path.length < 3) continue;
    const before = Uint8Array.from(h, (v) => (v < SEA_LEVEL ? 1 : 0));
    ridgeThrough(g, h, path, RANGE_HEIGHT[f.attrs.height ?? "high"] ?? 35, rangeRnd);
    for (let i = 0; i < g.n; i++) if (before[i]) h[i] = Math.min(h[i], SEA_LEVEL - 1); // a ridge never makes new land
    const pts: number[] = []; for (const c of path) pts.push(g.x[c], g.y[c]);
    filled.set(f.id, { kind: "line", points: chaikinOpen(pts, 2).points });
  }
  lap("ranges", 3);

  const cl = climate(g, h);
  lap("climate", 4);

  // rivers: hand-drawn ones are carved in, so generated tributaries flow into them
  const drawnRiver = new Uint8Array(g.n);
  for (const f of m.features.filter((x) => x.type === "river" && x.kind === "line")) {
    const p = f.points;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const steps2 = Math.max(1, Math.ceil(Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) / (g.spacing / 2)));
      for (let t = 0; t <= steps2; t++) { const c = findCell(g, p[k] + ((p[k + 2] - p[k]) * t) / steps2, p[k + 1] + ((p[k + 3] - p[k + 1]) * t) / steps2); if (h[c] >= SEA_LEVEL) { drawnRiver[c] = 1; h[c] = Math.max(SEA_LEVEL + 0.5, h[c] - 3); } }
    }
  }
  const genRivers = m.generate.find((x) => x.type === "river");
  const w = computeWater(g, h, cl.prec, { drawnRiver, maxRivers: genRivers?.attrs.count ? Number(genRivers.attrs.count) : undefined });
  const rivers = [...w.rivers].sort((x, y) => y.flow - x.flow);
  // named rivers without points take the best matching generated river (G7)
  for (const f of m.features.filter((x) => x.type === "river" && x.kind === "none")) {
    const from = m.features.find((x) => x.id === f.attrs.from), to = m.features.find((x) => x.id === f.attrs.to);
    const fromPts = from ? (filled.get(from.id)?.points ?? from.points) : [], toPts = to ? (filled.get(to.id)?.points ?? to.points) : [];
    let best = -1, bestScore = Infinity;
    rivers.forEach((r, k) => {
      if (r.mouth === "river") return;
      const n2 = r.points.length;
      let score = -Math.log(1 + r.flow) * g.spacing * 4;
      if (fromPts.length) score += distanceToLine(r.points[0], r.points[1], fromPts);
      if (toPts.length > 2) score += distanceToLine(r.points[n2 - 2], r.points[n2 - 1], toPts);
      if (score < bestScore) { bestScore = score; best = k; }
    });
    if (best >= 0) { const r = rivers.splice(best, 1)[0]; filled.set(f.id, { kind: "line", points: r.points, widths: r.widths }); }
  }
  rivers.forEach((r, k) => features.push({ ...genFeature("river", k + 1, r.points, {}), kind: "line", rank: r.flow >= 8 ? 2 : r.flow >= 3 ? 3 : 4, widths: r.widths }));
  const lakesFromRivers = components(g, w.lake);
  for (let k = 0; k < lakesFromRivers.count; k++) {
    const mask = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) if (lakesFromRivers.id[i] === k) mask[i] = 1;
    const rings = maskRings(g, mask, 2); if (!rings.length) continue;
    features.push(genFeature("sea", features.filter((x) => x.type === "sea").length + 1, rings[0], { kind: "lake" }));
  }
  lap("rivers", 5);

  // biomes; hand-drawn forests are kept and set the biome under them (kind=conifer is taiga, and so on)
  const bio = computeBiomes(g, h, cl, w);
  const drawnForest = new Uint8Array(g.n);
  for (const f of m.features.filter((x) => x.type === "forest" && x.kind === "area")) {
    const b = FOREST_KIND[f.attrs.kind ?? ""] ?? BIOME["temperate-forest"];
    for (let i = 0; i < g.n; i++) if (h[i] >= SEA_LEVEL && pointInPolygon(g.x[i], g.y[i], f.points)) { bio.biome[i] = b; drawnForest[i] = 1; }
  }
  // forests: connected forest-biome cells outside the drawn forests
  const forestMask = new Uint8Array(g.n);
  // coastal cells stick out past the coastline, so forests keep off cells that touch water (a shore strip)
  const shore = (i: number) => { for (const q of neighbours(g, i)) if (h[q] < SEA_LEVEL || w.lake[q]) return true; return false; };
  for (let i = 0; i < g.n; i++) if (BIOMES[bio.biome[i]].forest && !drawnForest[i] && !w.lake[i] && h[i] >= SEA_LEVEL && !shore(i)) forestMask[i] = 1;
  const fc = components(g, forestMask);
  const regions: { cells: number[]; kind: string }[] = Array.from({ length: fc.count }, () => ({ cells: [], kind: "" }));
  for (let i = 0; i < g.n; i++) if (fc.id[i] >= 0) regions[fc.id[i]].cells.push(i);
  for (const r of regions) { const c = new Map<string, number>(); for (const i of r.cells) { const k = forestKindOf(bio.biome[i]); c.set(k, (c.get(k) ?? 0) + 1); } r.kind = [...c].sort((a, b) => b[1] - a[1])[0][0]; }
  regions.sort((a, b) => b.cells.length - a.cells.length || a.cells[0] - b.cells[0]);
  const ringOf = (cells: number[]) => { const mk = new Uint8Array(g.n); for (const c of cells) mk[c] = 1; return maskRings(g, mk, 2).sort((a, b) => b.length - a.length)[0]; };
  const used = new Set<number>();
  // forests asked for by name without points: the largest matching forest on their landmass (G7)
  for (const f of m.features.filter((x) => x.type === "forest" && x.kind === "none")) {
    const on = landCells.get(f.attrs.on ?? ""); const onSet = on ? new Set(on) : null;
    let best = -1;
    regions.forEach((r, k) => { if (used.has(k) || best >= 0) return; if (onSet && !r.cells.some((c) => onSet.has(c))) return; if (f.attrs.kind && r.kind !== f.attrs.kind && f.attrs.kind !== "mixed") return; best = k; });
    if (best < 0) continue;
    used.add(best); const ring = ringOf(regions[best].cells); if (ring) filled.set(f.id, { kind: "area", points: ring });
  }
  const genForests = m.generate.find((x) => x.type === "forest");
  const maxForests = genForests?.attrs.count ? Number(genForests.attrs.count) : Infinity;
  let nForest = 0;
  regions.forEach((r, k) => {
    if (used.has(k) || nForest >= maxForests || r.cells.length < 12) return;
    const ring = ringOf(r.cells); if (!ring) return;
    features.push({ ...genFeature("forest", ++nForest, ring, { kind: r.kind }), rank: 3 });
  });
  lap("biomes", 6);

  // cultures and names (G6): every feature the file does not name gets a name in its culture's sound
  const cul = computeCultures(g, h, cl, bio.biome, randomFor(seed, "cultures"));
  const chains = new Map(SOUNDS.map((s) => [s.key, new NameChain(s.corpus)]));
  const nameRnd = randomFor(seed, "names");
  const usedNames = new Set<string>(m.features.map((f) => f.label).filter(Boolean));
  const names = new Map<string, { name: string; culture: string }>();
  const cultureAt = (x: number, y: number) => {
    let c = findCell(g, x, y);
    if (cul.of[c] < 0) { let best = -1, bd = Infinity; for (const q of neighbours(g, c)) for (const r of [q, ...neighbours(g, q)]) if (cul.of[r] >= 0) { const d = (g.x[r] - x) ** 2 + (g.y[r] - y) ** 2; if (d < bd) { bd = d; best = r; } } if (best >= 0) c = best; }
    return cul.of[c] >= 0 ? cul.list[cul.of[c]] : cul.list[0];
  };
  const nameOf = (f: Feature) => {
    if (!cul.list.length || f.label || f.type === "label" || f.type === "settlement" || f.type === "marker") return; // settlements: slice 2.6
    const pts = filled.get(f.id)?.points ?? f.points; if (!pts.length) return;
    const at = f.type === "river" ? [pts[pts.length - 2], pts[pts.length - 1]] : labelPoint({ ...f, points: pts, kind: filled.get(f.id)?.kind ?? f.kind });
    if (!at) return;
    const culture = cultureAt(at[0], at[1]);
    const word = chains.get(culture.sound)!.name(nameRnd, usedNames);
    names.set(f.id, { name: featureName(f.type, word, nameRnd, f.attrs), culture: culture.sound });
  };
  for (const f of m.features) nameOf(f);
  for (const f of features) nameOf(f);
  lap("names", 7);

  // relief: every land cell (drawn or generated), for shading
  const starts: number[] = [0]; const polys: number[] = []; const height: number[] = []; const biome: number[] = [];
  for (let i = 0; i < g.n; i++) {
    if (h[i] < SEA_LEVEL) continue;
    for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) polys.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
    starts.push(polys.length); height.push(h[i]); biome.push(bio.biome[i]);
  }
  lap("relief", 8);
  void handDrawn;
  return { version: GENERATOR_VERSION, features, filled, terrain: { starts: Int32Array.from(starts), polys: Float32Array.from(polys), height: Float32Array.from(height), biome: Uint8Array.from(biome), spacing: g.spacing }, timings, graph: g, h, climate: cl, water: w, biomes: bio, cultures: cul, names };
}

function largestLand(g: CellGraph, h: Float32Array): number[] {
  const land = Uint8Array.from(h, (v) => (v >= SEA_LEVEL ? 1 : 0)); const c = components(g, land);
  const size = new Int32Array(c.count); for (let i = 0; i < g.n; i++) if (c.id[i] >= 0) size[c.id[i]]++;
  let best = 0; for (let k = 1; k < c.count; k++) if (size[k] > size[best]) best = k;
  const out: number[] = []; for (let i = 0; i < g.n; i++) if (c.id[i] === best) out.push(i); return out;
}

/** A path across a piece of land between its two most distant inland cells, keeping away from the coast. */
function inlandPath(g: CellGraph, h: Float32Array, cells: number[]): number[] {
  const inSet = new Uint8Array(g.n); for (const c of cells) inSet[c] = 1;
  // distance to the coast, in cells
  const dist = new Int32Array(g.n).fill(-1); let frontier: number[] = [];
  for (const c of cells) for (const q of neighbours(g, c)) if (!inSet[q] || h[q] < SEA_LEVEL) { dist[c] = 0; frontier.push(c); break; }
  let d = 0;
  while (frontier.length) { const next: number[] = []; d++; for (const c of frontier) for (const q of neighbours(g, c)) if (inSet[q] && dist[q] < 0) { dist[q] = d; next.push(q); } frontier = next; }
  const deepest = Math.max(...cells.map((c) => dist[c]));
  const core = cells.filter((c) => dist[c] >= Math.max(1, deepest * 0.5));
  if (core.length < 2) return [];
  // two far-apart core cells: from the first, the farthest; then from that, the farthest
  const far = (from: number) => { let b = from, bd = -1; for (const c of core) { const dd = (g.x[c] - g.x[from]) ** 2 + (g.y[c] - g.y[from]) ** 2; if (dd > bd) { bd = dd; b = c; } } return b; };
  const a = far(core[0]), b = far(a);
  // cheapest path over the land, where cells near the coast cost more
  const cost = new Float64Array(g.n).fill(Infinity), prev = new Int32Array(g.n).fill(-1); cost[a] = 0;
  const open = new Set([a]);
  while (open.size) {
    let c = -1, cc = Infinity; for (const o of open) if (cost[o] < cc) { cc = cost[o]; c = o; }
    open.delete(c); if (c === b) break;
    for (const q of neighbours(g, c)) {
      if (!inSet[q]) continue;
      const step = 1 + 6 / (1 + Math.max(0, dist[q])); const nc = cost[c] + step;
      if (nc < cost[q]) { cost[q] = nc; prev[q] = c; open.add(q); }
    }
  }
  const path: number[] = []; for (let c = b; c >= 0; c = prev[c]) path.unshift(c);
  return path[0] === a ? path : [];
}

function genFeature(type: string, n: number, points: number[], attrs: Record<string, string>): Feature {
  // kind and rank are set by the caller where they differ (rivers are lines)
  return { id: `generated.${type}.${n}`, type, label: "", section: "generated", layer: null, kind: "area", points, rank: type === "landmass" ? 1 : 3, hidden: false, attrs, line: 0 };
}

/** The model with generated content merged in: requested features get their geometry, new ones are added. */
export function withGenerated(m: MapModel, gen: Generated): MapModel {
  const named = (f: Feature): Feature => { const nm = gen.names.get(f.id); return nm && !f.label ? { ...f, label: nm.name, attrs: { ...f.attrs, culture: f.attrs.culture ?? nm.culture } } : f; };
  const features = m.features.map((f) => { const x = gen.filled.get(f.id); return named(x ? { ...f, kind: x.kind, points: x.points, ...(x.widths ? { widths: x.widths } : {}) } : f); });
  let generated = gen.features.map((f) => named({ ...f, attrs: { ...f.attrs } }));
  // overrides of generated features (G6: generated names stay editable). Matching by at= after the map changes: slice 2.7.
  for (const o of m.pendingOverrides) {
    const f = generated.find((x) => x.id === o.name); if (!f) continue;
    if (o.form === "delete") generated = generated.filter((x) => x !== f); else applyEdit(f, o);
  }
  return { ...m, features: [...features, ...generated], terrain: gen.terrain };
}
