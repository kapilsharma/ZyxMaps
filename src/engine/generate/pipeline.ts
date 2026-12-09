// Generation pipeline (ADR 0005): ordered steps, each with its own random function, reporting
// progress and timings. Input is the map model (authored features are fixed); output is generated
// features plus per-cell data for the renderers. Engine code: runs in Node and in a worker.
import { applyShifts } from "./shift.ts";
import type { Feature, MapModel, Terrain } from "../model/map.ts";
import type { Stmt } from "../format/ast.ts";
import { buildGraph, findCell, neighbours, type CellGraph } from "./graph.ts";
import { randomFor, between, type Random } from "./random.ts";
import { SEA_LEVEL, TEMPLATES, applySteps, parseTemplate, ridgeThrough } from "./heightmap.ts";
import { components, maskRings } from "./coast.ts";
import { outlineArea } from "../geometry/brush.ts";
import { climate, type Climate } from "./climate.ts";
import { water as computeWater, type Water } from "./rivers.ts";
import { cultures as computeCultures, type Cultures } from "./cultures.ts";
import { NameChain, SOUNDS, featureName } from "./names.ts";
import { NamesGenerator } from "./world/names.ts";
import { applyEdit, labelPoint, defaultRank } from "../model/map.ts";
import { siteData, pickCell, type Placed } from "./settlements.ts";
import { travelCost, cheapestPath } from "./roads.ts";
import { biomes as computeBiomes, BIOMES, BIOME, FOREST_KIND, forestKindOf, type Biomes } from "./biomes.ts";
import { chaikinOpen, distanceToLine } from "../geometry/line.ts";
import { pointInPolygon } from "../geometry/polygon.ts";
import { fbm } from "./noise.ts";
import { generateWorld, readWorldSettings } from "./world/index.ts";
import { SHOW_DEFAULT, SHOW_KINDS } from "../format/validator.ts";

export const GENERATOR_VERSION = "zyx-gen 0.11.0";
/** Map levels that have generated content: worlds and regions (terrain), cities (G5: districts, wall, streets). */
export const generatesAt = (level: string) => level === "world" || level === "region" || level === "city";


export interface Generated {
  version: string;
  /** New features (section "generated") and authored features that got their geometry here (by id). */
  features: Feature[];
  filled: Map<string, Filled>;
  terrain: Terrain;
  timings: Record<string, number>;
  /** The world type of a random world (ADR 0009: Azgaar's heightmap templates), e.g. "archipelago". */
  worldType?: string;
  /** A random world's options as `world:` lines, each `random` resolved (ADR 0010): written at lock. */
  world?: Record<string, string>;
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
export interface Filled { kind: "area" | "line" | "point"; points: number[]; widths?: number[]; mapWidths?: boolean; }

export interface GenerateOptions {
  cells?: number;
  onProgress?: (step: string, done: number, total: number) => void;
  /** The world type of a random world (one of WORLD_TYPES); by default one is picked from the seed. */
  worldType?: string;
}

const REGION: Record<string, [number, number]> = {
  north: [50, 22], south: [50, 78], east: [78, 50], west: [22, 50], center: [50, 50],
  northeast: [76, 24], northwest: [24, 24], southeast: [76, 76], southwest: [24, 76],
  equator: [50, 50], "far-north": [50, 8], "far-south": [50, 92],
};
const SIZE: Record<string, number> = { tiny: 3, small: 7, medium: 12, large: 17, huge: 24 };
/** Sizes for `generate landmass` without a size: mostly small, some tiny, a few medium. */
const SIZE_MIX = ["tiny", "tiny", "small", "small", "small", "medium"];
export const RANGE_HEIGHT: Record<string, number> = { low: 15, medium: 25, high: 35, towering: 48 };

/** The intent words the generator reads (for messages; see templateFor). */
export const INTENT_WORDS = "archipelago, islands, isles, one continent, pangea, supercontinent";
/** Whether the generator reads the intent of this map at all: world and region maps that are not child maps. */
export const readsIntent = (m: MapModel) => (m.level === "world" || m.level === "region") && !m.parent;

/** Which template the intent asks for, from words in the intent lines. */
/**
 * A random world (ADR 0009): a world or region map without a parent that asks for no land of its own,
 * by drawing it, naming it or a `generate landmass` line. Its land comes from Azgaar's world types.
 */
export function isRandomWorld(m: MapModel): boolean {
  return !m.parent && (m.level === "world" || m.level === "region") && !m.features.some((f) => f.type === "landmass") && !m.generate.some((x) => x.type === "landmass");
}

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
  // A world drawn by hand starts from plain sea: its drawn land covers 8 % of the map or more, and no
  // land is asked for without points. A few islands painted on a generated world (the land brush,
  // slice 3.3), or a requested landmass that got points, keep the template around them.
  const drawnArea = drawnLand.reduce((a, f) => a + outlineArea(f.points), 0);
  const asksForLand = requests.length > 0 || m.generate.some((x) => x.type === "landmass");
  // a child map (ADR 0001) has the land its parent gives it: never a template of its own
  const handDrawn = !!m.parent || (!asksForLand && drawnArea >= 0.08 * g.width * g.height);
  const fixedLand = drawnLand.length > 0;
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
    for (let k = 0; k < count; k++) reqs.push({ id: null, shape: gl.attrs.shape ?? "round", region: gl.attrs.region, size: gl.attrs.size ?? SIZE_MIX[Math.floor(rnd() * SIZE_MIX.length)] });
  }
  const centres: [number, number, number][] = [];
  const layers = reqs.map((q) => {
    const layer = new Float32Array(g.n);
    const r = (SIZE[q.size] ?? 12) * between(rnd, 0.9, 1.12); // no two the same size, and never past the next size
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
    const bays: [number, number, number, number][] = []; // the same, cut out of the land
    // offsets are in % of the map width on both axes (1 % of the width is `aspect` % of the height)
    // (kept inside the map, so land asked for near an edge is not lost off it)
    const at = (u: number, v: number): [number, number] => [Math.max(4, Math.min(96, cx + u)), Math.max(6, Math.min(94, cy + v * aspect))];
    const turn = between(rnd, 0, 2 * Math.PI);
    const rot = (u: number, v: number, a = turn): [number, number] => [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)];
    const count = (a: number, b: number) => Math.floor(between(rnd, a, b + 1));
    if (q.shape === "crescent") {
      const rr = r * 0.7, ry = rr * aspect * 0.8; // keep the whole arc inside the map, near its region
      cy = Math.max(6 + ry, Math.min(94 - ry, cy));
      for (let a2 = 40; a2 <= 320; a2 += 12) { const t2 = (a2 * Math.PI) / 180; const w = Math.sin(((a2 - 40) / 280) * Math.PI); hills.push([cx + rr * Math.cos(t2), cy + ry * Math.sin(t2), 30 + 12 * w, r * (0.07 + 0.09 * w)]); }
    } else if (q.shape === "long") { // a chain of hills, tilted up to about 35°, thicker in some places
      const tilt = between(rnd, -0.6, 0.6);
      for (let k = -3; k <= 3; k++) hills.push([...at(...rot(k * r * 0.4, between(rnd, -0.12, 0.12) * r, tilt)), between(rnd, 30, 38), r * between(rnd, 0.22, 0.34)]);
    } else if (q.shape === "archipelago") {
      for (let k = 0; k < 9; k++) hills.push([cx + between(rnd, -r * 1.3, r * 1.3), cy + between(rnd, -r, r), 30, r * between(rnd, 0.07, 0.14)]);
    } else if (q.shape === "peninsula") { // broad at its base, narrowing to a point, in any direction
      for (let k = 0; k < 6; k++) hills.push([...at(...rot(-r + k * r * 0.38, between(rnd, -0.1, 0.1) * r)), 40 - k * 2, r * (0.42 - k * 0.05)]);
    } else { // round, island, ragged: a stretched core with lobes around it, and bays cut into it
      const ragged = q.shape === "ragged";
      const e = between(rnd, 1.3, 2.3); // how much longer than wide
      for (let k = -1; k <= 1; k++) hills.push([...at(...rot(k * r * 0.35 * (e - 0.8), 0)), k ? 34 : 40, r * 0.42]); // the core, along its length
      for (let k = count(ragged ? 8 : 4, ragged ? 11 : 6); k > 0; k--) {
        const a = between(rnd, 0, 2 * Math.PI), d = r * between(rnd, 0.35, ragged ? 0.95 : 0.8);
        hills.push([...at(...rot(d * Math.cos(a) * e, (d * Math.sin(a)) / e)), between(rnd, 24, 36), r * between(rnd, ragged ? 0.14 : 0.22, ragged ? 0.3 : 0.42)]);
      }
      for (let k = count(ragged ? 3 : 0, ragged ? 5 : 2); k > 0; k--) {
        const a = between(rnd, 0, 2 * Math.PI), d = r * between(rnd, 0.7, 1.0);
        bays.push([...at(...rot(d * Math.cos(a) * e, (d * Math.sin(a)) / e)), between(rnd, 18, 28), r * between(rnd, 0.12, 0.22)]);
      }
    }
    for (const [x, y, height, rad] of hills) applySteps(g, layer, [{ op: "hill", count: [1, 1], height: [height, height * 1.1], x: [x, x], y: [y, y], radius: rad }], rnd, seed);
    for (const [x, y, height, rad] of bays) applySteps(g, layer, [{ op: "pit", count: [1, 1], height: [height, height * 1.1], x: [x, x], y: [y, y], radius: rad }], rnd, seed);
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
  if (fixedLand) {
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

/**
 * Landmasses asked for by name that still touch (through the starting pattern's land, or because they
 * lie close) are cut apart by a strait, so each keeps an outline of its own. Every land cell joins the
 * nearest requested land, by steps over land; a cell next to land of an earlier request becomes sea.
 */
function separateRequests(g: CellGraph, h: Float32Array, seeds: Map<string, number>, inside: Uint8Array) {
  const starts = [...seeds.values()].filter((c) => h[c] >= SEA_LEVEL && !inside[c]);
  if (starts.length < 2) return;
  const own = new Int32Array(g.n).fill(-1); const queue: number[] = [];
  starts.forEach((c, k) => { if (own[c] < 0) { own[c] = k; queue.push(c); } });
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    for (const q of neighbours(g, c)) if (own[q] < 0 && h[q] >= SEA_LEVEL && !inside[q]) { own[q] = own[c]; queue.push(q); }
  }
  const cut: number[] = [];
  for (let i = 0; i < g.n; i++) if (own[i] > 0) for (const q of neighbours(g, i)) if (own[q] >= 0 && own[q] < own[i]) { cut.push(i); break; }
  for (const i of cut) h[i] = SEA_LEVEL - 1;
}

export function generate(m: MapModel, opts: GenerateOptions = {}): Generated {
  const timings: Record<string, number> = {};
  const steps = ["graph", "terrain", "coasts", "ranges", "climate", "rivers", "biomes", "settlements", "roads", "names", "relief"];
  let t = performance.now();
  const lap = (name: string, i: number) => { const now = performance.now(); timings[name] = now - t; t = now; opts.onProgress?.(name, i + 1, steps.length); };
  const seed = m.seed;
  const cells = opts.cells ?? (m.level === "world" ? 10000 : m.level === "region" ? 8000 : 4000);
  // a map that asks for no land of its own is a random world (ADR 0009): Azgaar's world types and
  // physical steps (land, lakes, climate, rivers, biomes), with a world type picked from the seed
  const settings = readWorldSettings(m.world); // the map's world: section (ADR 0010)
  if (opts.worldType && !settings.type) settings.type = opts.worldType;
  const world = isRandomWorld(m) ? generateWorld(m.width, m.height, cells, seed, settings) : null;
  const g = world ? world.engine.graph : buildGraph(m.width, m.height, cells, randomFor(seed, "graph"));
  lap("graph", 0);
  const h = new Float32Array(g.n);
  const { inside, seeds, handDrawn } = world ? { inside: new Uint8Array(g.n), seeds: new Map<string, number>(), handDrawn: false } : generateTerrain(m, g, seed, randomFor(seed, "terrain"), h);
  if (world) h.set(world.engine.h);
  // no land at the map edge, except in a random world, whose types (an inland sea, a desert) need land there, as in Azgaar's
  if (!world) for (let i = 0; i < g.n; i++) if (g.border[i] && !inside[i]) h[i] = Math.min(h[i], SEA_LEVEL - 5);
  separateRequests(g, h, seeds, inside);
  lap("terrain", 1);
  const features: Feature[] = []; const filled = new Map<string, Filled>();
  const landCells = new Map<string, number[]>(); // land cells of each requested or drawn landmass, by feature id
  const givenNames = new Map<string, string>(); // a random world's names of islands, lakes and rivers (Azgaar's), by feature id
  if (world) {
    // Azgaar's islands and lakes (features-generator.ts), as landmass and lake features
    const SIZE_OF: Record<string, string> = { continent: "large", island: "small", isle: "tiny", lake_island: "tiny" };
    const add = (f: Feature, name?: string) => { features.push(f); if (name) givenNames.set(f.id, name); };
    for (const o of world.engine.lands) add(genFeature("landmass", features.filter((f) => f.type === "landmass").length + 1, o.points, { size: SIZE_OF[o.subtype] ?? "small" }), o.name);
    for (const o of world.engine.lakes) add(genFeature("sea", features.filter((f) => f.type === "sea").length + 1, o.points, { kind: "lake" }), o.name);
  } else {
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

  const cl = world ? world.engine.climate : climate(g, h);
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
  // a town that asks for a lake shore on named land gets a lake to stand by: lakes otherwise form only
  // where the relief happens to hold one. A small basin is dug in the land's lowlands, as near its
  // heart as will hold water, before water is traced, so the water step fills it as a lake.
  for (const f of m.features) {
    if (f.type !== "settlement" || f.kind !== "none" || f.attrs.place !== "lake-shore") continue;
    const c0 = seeds.get(f.attrs.on ?? ""); if (c0 === undefined) continue;
    // the land's cells, nearest its heart first; a lake in its lowlands, where a town can stand
    const seen = new Uint8Array(g.n); seen[c0] = 1; const near = [c0];
    for (let k = 0; k < near.length && near.length < 6000; k++) for (const q of neighbours(g, near[k])) if (!seen[q] && h[q] >= SEA_LEVEL) { seen[q] = 1; near.push(q); }
    const low = (c: number) => h[c] >= SEA_LEVEL + 4 && h[c] <= SEA_LEVEL + 18;
    const order = [...near.filter(low), ...near.filter((c) => !low(c))];
    for (const c of order) {
      const basin = new Set([c, ...neighbours(g, c)]);
      let rimLow = Infinity; for (const b of basin) for (const q of neighbours(g, b)) if (!basin.has(q)) rimLow = Math.min(rimLow, h[q]);
      const floor = Math.max(SEA_LEVEL + 0.5, rimLow - 4);
      if (rimLow - floor < 2) continue; // too close to the sea here
      for (const b of basin) h[b] = Math.min(h[b], floor);
      break;
    }
  }
  const genRivers = m.generate.find((x) => x.type === "river");
  const w = world ? world.engine.water : computeWater(g, h, cl.prec, { drawnRiver, maxRivers: genRivers?.attrs.count ? Number(genRivers.attrs.count) : undefined });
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
    if (best >= 0) { const r = rivers.splice(best, 1)[0]; filled.set(f.id, { kind: "line", points: r.points, widths: r.widths, ...(r.mapWidths ? { mapWidths: true } : {}) }); }
  }
  rivers.forEach((r, k) => { const f: Feature = { ...genFeature("river", k + 1, r.points, {}), kind: "line", rank: r.flow >= 8 ? 2 : r.flow >= 3 ? 3 : 4, widths: r.widths, ...(r.mapWidths ? { mapWidths: true } : {}) }; features.push(f); if (r.name) givenNames.set(f.id, r.name); });
  const lakesFromRivers = components(g, world ? new Uint8Array(g.n) : w.lake); // a random world's lakes are features already
  for (let k = 0; k < lakesFromRivers.count; k++) {
    const mask = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) if (lakesFromRivers.id[i] === k) mask[i] = 1;
    const rings = maskRings(g, mask, 2); if (!rings.length) continue;
    features.push(genFeature("sea", features.filter((x) => x.type === "sea").length + 1, rings[0], { kind: "lake" }));
  }
  placeNamedSeas(m, g, h, w, filled);
  lap("rivers", 5);

  // biomes; hand-drawn forests are kept and set the biome under them (kind=conifer is taiga, and so on)
  const bio = world ? world.engine.biomes : computeBiomes(g, h, cl, w);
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

  const cul = world ? world.engine.cultures : computeCultures(g, h, cl, bio.biome, randomFor(seed, "cultures"));

  // settlements (G2, G7): named ones first at their hints, then the rest by score with spacing
  const cellsAlong = (p: number[]) => { const out = new Set<number>(); if (p.length === 2) { out.add(findCell(g, p[0], p[1])); return out; }
    for (let k = 0; k + 3 < p.length; k += 2) { const st = Math.max(1, Math.ceil(Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) / (g.spacing / 2))); for (let t = 0; t <= st; t++) out.add(findCell(g, p[k] + ((p[k + 2] - p[k]) * t) / st, p[k + 1] + ((p[k + 3] - p[k + 1]) * t) / st)); }
    return out; };
  const riverCells = new Uint8Array(g.n);
  for (const r of w.rivers) for (const c of r.cells.slice(0, -1)) riverCells[c] = 1;
  for (let i = 0; i < g.n; i++) if (drawnRiver[i]) riverCells[i] = 1;
  const site = siteData(g, h, bio.biome, w, riverCells);
  const landComp = components(g, Uint8Array.from(h, (v, i) => (v >= SEA_LEVEL && !w.lake[i] ? 1 : 0)));
  const geomOf = (id: string) => { const x = m.features.find((q) => q.id === id) ?? features.find((q) => q.id === id); if (!x) return null; const fl = filled.get(id); return { f: x, points: fl?.points ?? x.points, kind: fl?.kind ?? x.kind }; };
  const placed: Placed[] = [];
  for (const x of m.features) if (x.type === "settlement" && x.kind === "point") placed.push({ cell: findCell(g, x.points[0], x.points[1]), kind: x.attrs.kind ?? "town", id: x.id });
  const settleRnd = randomFor(seed, "settlements");
  const placeOk = (place: string | undefined): ((i: number) => boolean) => {
    switch (place) {
      case "river-bank": return (i) => site.river[i] === 1;
      case "river-mouth": return (i) => site.mouth[i] === 1;
      case "coast": return (i) => site.coast[i] === 1;
      case "lake-shore": return (i) => site.lakeShore[i] === 1;
      case "island": return (i) => landComp.id[i] >= 0 && landSize(landComp.id[i]) < 150;
      case "hill": return (i) => { for (const q of neighbours(g, i)) if (h[q] > h[i]) return false; return h[i] > 30; };
      case "valley": return (i) => { let up = 0; for (const q of neighbours(g, i)) if (h[q] > h[i] + 2) up++; return up >= 3; };
      case "pass": return (i) => h[i] > 50;
      case "plain": return (i) => { for (const q of neighbours(g, i)) if (Math.abs(h[q] - h[i]) > 3) return false; return true; };
      default: return () => true;
    }
  };
  const sizes = new Int32Array(landComp.count); for (let i = 0; i < g.n; i++) if (landComp.id[i] >= 0) sizes[landComp.id[i]]++;
  function landSize(c: number) { return sizes[c]; }
  for (const x of m.features.filter((q) => q.type === "settlement" && q.kind === "none")) {
    const kind = x.attrs.kind ?? "town";
    const tests: ((i: number) => boolean)[] = [];
    if (x.attrs.on) { const t = geomOf(x.attrs.on); if (t) { if (t.f.type === "landmass") { const lc = new Set(landCells.get(t.f.id) ?? []); tests.push((i) => lc.has(i)); } else { const cs = cellsAlong(t.points); tests.push((i) => cs.has(i)); } } }
    if (x.attrs.near) { const t = geomOf(x.attrs.near); if (t) { const lim = 5 * g.spacing; tests.push((i) => (t.kind === "area" && pointInPolygon(g.x[i], g.y[i], t.points)) || distanceToLine(g.x[i], g.y[i], t.points) < lim); } }
    if (x.attrs.place) tests.push(placeOk(x.attrs.place));
    if (x.attrs.region && REGION[x.attrs.region]) { const [rx, ry] = REGION[x.attrs.region]; tests.push((i) => Math.hypot(g.x[i] / g.width * 100 - rx, (g.y[i] / g.height * 100 - ry) / 2) < 22); }
    // relax hints one by one (last first) until a cell fits
    let cell = -1;
    for (let keep = tests.length; keep >= 0 && cell < 0; keep--) cell = pickCell(g, site, placed, kind, (i) => tests.slice(0, keep).every((t) => t(i)), settleRnd);
    if (cell < 0) continue;
    placed.push({ cell, kind, id: x.id });
    filled.set(x.id, { kind: "point", points: [g.x[cell], g.y[cell]] });
  }
  let nSettle = 0;
  if (world) {
    // a random world (issues #6, #8): Azgaar's towns, with their names, kinds, populations and what they have; a town
    // the file places keeps its cell. Then his states, provinces, cultures and religions as features of their own
    // (ADR 0010), each one area in parts, with ids from Azgaar's (generated.state.3) and links between them by id
    const taken = new Set(placed.map((p) => p.cell));
    const townId = new Map<number, string>(); // Azgaar's burg id to the settlement's id
    const realmId = (type: string, id: number | undefined) => (id ? `generated.${type}.${id}` : undefined);
    for (const t of world.engine.towns) {
      if (taken.has(t.cell)) continue;
      const attrs: Record<string, string> = { kind: t.kind, population: String(t.population) };
      if (t.port) attrs.port = "yes";
      for (const k of t.has) attrs[k] = "yes";
      if (t.state) attrs.state = realmId("state", t.state)!;
      if (t.religion) attrs.religion = realmId("religion", t.religion)!;
      const f: Feature = { ...genFeature("settlement", ++nSettle, [t.x, t.y], attrs), kind: "point", rank: defaultRank("settlement", t.kind) };
      features.push(f);
      placed.push({ cell: t.cell, kind: t.kind, id: f.id });
      townId.set(t.burg, f.id);
      if (t.name) givenNames.set(f.id, t.name);
    }
    const addRealms = (type: string, realms: typeof world.engine.states, of: Uint16Array) => {
      for (const r of realms) {
        const mask = new Uint8Array(g.n); let count = 0;
        for (let i = 0; i < g.n; i++) if (of[i] === r.id && h[i] >= SEA_LEVEL) { mask[i] = 1; count++; }
        if (count < 3) continue;
        const rings = maskRings(g, mask, 1).sort((a, b) => b.length - a.length).filter((ring, k) => !k || ring.length >= 24); // a part of a few cells is left out
        const attrs: Record<string, string> = { ...r.attrs };
        const { capital, culture, religion, state, origin } = r.refs;
        if (capital && townId.has(capital)) attrs.capital = townId.get(capital)!;
        if (culture) attrs.culture = realmId("culture", culture)!;
        if (religion) attrs.religion = realmId("religion", religion)!;
        if (state) attrs.state = realmId("state", state)!;
        if (origin) attrs.origin = realmId("religion", origin)!;
        features.push({ ...genFeature(type, r.id, rings[0], attrs), ...(rings.length > 1 ? { parts: rings } : {}), label: r.name, rank: defaultRank(type) });
      }
    };
    addRealms("state", world.engine.states, world.engine.stateOf);
    addRealms("province", world.engine.provinces, world.engine.provinceOf);
    addRealms("culture", world.engine.cultureRealms, world.engine.cultureOf);
    addRealms("religion", world.engine.religions, world.engine.religionOf);
  }
  // the rest: generate lines, or a default hierarchy (a capital per culture, cities and towns by land area)
  let landN = 0; for (let i = 0; i < g.n; i++) if (landComp.id[i] >= 0) landN++;
  const genLines = world ? [] : m.generate.filter((q) => q.type === "settlement"); // a random world has Azgaar's towns
  // `generate settlement(kind=..., count=...)` lines; kinds they do not mention keep the default hierarchy
  const wanted: { kind: string; count: number; rank?: number }[] = genLines.map((q) => ({ kind: q.attrs.kind ?? "town", count: Math.min(500, Number(q.attrs.count ?? 1)), rank: q.attrs.rank ? Number(q.attrs.rank) : undefined }));
  const defaults = [{ kind: "capital", count: cul.list.length }, { kind: "city", count: Math.round(landN / 300) }, { kind: "town", count: Math.round(landN / 150) }];
  if (!world) for (const d of defaults) if (!wanted.some((x) => x.kind === d.kind)) wanted.push(d);
  const order = ["capital", "city", "port", "town", "fort", "village", "hamlet"];
  wanted.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  for (const want of wanted) {
    for (let k = 0; k < want.count; k++) {
      let ok: (i: number) => boolean = () => true;
      if (want.kind === "capital") { // one capital per culture, in its own land
        const have = new Set(placed.filter((p) => p.kind === "capital").map((p) => cul.of[p.cell]));
        const free = cul.list.find((c) => !have.has(c.id)); if (!free) break;
        ok = (i) => cul.of[i] === free.id;
      }
      if (want.kind === "port") ok = (i) => site.coast[i] === 1;
      const cell = pickCell(g, site, placed, want.kind, ok, settleRnd);
      if (cell < 0) break;
      const id = `generated.settlement.${++nSettle}`;
      placed.push({ cell, kind: want.kind, id });
      features.push({ ...genFeature("settlement", nSettle, [g.x[cell], g.y[cell]], { kind: want.kind }), kind: "point", rank: want.rank ?? defaultRank("settlement", want.kind) });
    }
  }
  lap("settlements", 7);

  // roads (G2): least-cost paths; existing roads are cheap so roads merge into networks
  const tcost = travelCost(g, h, bio.biome, riverCells, w.lake);
  const roadCells = new Uint8Array(g.n);
  for (const x of m.features.filter((q) => q.type === "road" && q.kind === "line")) for (const c of cellsAlong(x.points)) if (Number.isFinite(tcost[c])) roadCells[c] = 1;
  const roadLine = (cells: number[]) => { const pts: number[] = []; for (const c of cells) pts.push(g.x[c], g.y[c]); return chaikinOpen(pts, 1).points; }; // one pass: more would cut coastal corners
  // roads the file names without points (kings_road is road(from=zyx, to=harrow))
  const cellOf = (id?: string) => { const p = placed.find((q) => q.id === id); return p ? p.cell : -1; };
  for (const x of m.features.filter((q) => q.type === "road" && q.kind === "none")) {
    const a = cellOf(x.attrs.from), b = cellOf(x.attrs.to); if (a < 0 || b < 0) continue;
    const path = cheapestPath(g, tcost, roadCells, a, (i) => i === b); if (path.length < 2) continue;
    for (const c of path) roadCells[c] = 1;
    filled.set(x.id, { kind: "line", points: roadLine(path) });
  }
  const rank = (k: string) => { const r = order.indexOf(k); return r < 0 ? 9 : r; };
  const bySize = world ? [] : [...placed].sort((p, q) => rank(p.kind) - rank(q.kind) || p.cell - q.cell); // a random world has Azgaar's roads
  const linked = new Set<number>(); const firstOnLand = new Set<number>();
  let nRoad = 0;
  if (world) {
    // a random world (issue #7): Azgaar's roads, trails and sea routes with their names (shown close in), and his
    // markers with their names and legends
    for (const r of world.engine.routes) {
      if (r.points.length < 4) continue;
      features.push({ ...genFeature("road", ++nRoad, r.points, { kind: r.kind }), kind: "line", label: r.name ?? "", rank: r.kind === "road" ? 4 : 5 });
    }
    // relief icons (#9): one stamp feature per symbol and size, its points at each icon's foot
    const RELIEF_SYMBOL: Record<string, string> = { mountSnow: "snowy-mountain", mount: "mountain", hill: "hill" };
    const groups = new Map<string, number[]>();
    for (const r of world.engine.relief ?? []) {
      const size = Math.max(4, Math.round(r.s / 4) * 4);
      const key = RELIEF_SYMBOL[r.type] + "|" + size; const list = groups.get(key) ?? []; groups.set(key, list);
      list.push(Math.round((r.x + r.s / 2) * 10) / 10, Math.round((r.y + r.s) * 10) / 10);
    }
    let nStamp = 0;
    for (const [key, points] of groups) { const [symbol, size] = key.split("|"); features.push({ ...genFeature("stamp", ++nStamp, points, { symbol, size }), kind: "points", rank: 3 }); }
    let nMarker = 0;
    for (const mk of world.engine.markers) {
      features.push({ ...genFeature("marker", ++nMarker, [mk.x, mk.y], { kind: mk.kind, icon: mk.icon, text: mk.note }), kind: "point", label: mk.name, rank: 3 });
    }
  }
  for (const p of bySize) {
    const comp = landComp.id[p.cell]; if (comp < 0) continue;
    if (!firstOnLand.has(comp)) { firstOnLand.add(comp); linked.add(p.cell); continue; } // the most important place on each landmass starts its network
    const small = p.kind === "village" || p.kind === "hamlet";
    const path = cheapestPath(g, tcost, roadCells, p.cell, (i) => linked.has(i) || roadCells[i] === 1, small ? 14 : Infinity);
    linked.add(p.cell);
    if (path.length < 2) continue;
    for (const c of path) roadCells[c] = 1;
    const kind = p.kind === "capital" || p.kind === "city" ? "highway" : small ? "path" : "road";
    features.push({ ...genFeature("road", ++nRoad, roadLine(path), { kind }), kind: "line", rank: 4 });
  }
  lap("roads", 8);

  // cultures and names (G6): every feature the file does not name gets a name in its culture's sound
  const chains = new Map(SOUNDS.map((s) => [s.key, new NameChain(s.corpus)]));
  const nameRnd = randomFor(seed, "names");
  const usedNames = new Set<string>(m.features.map((f) => f.label).filter(Boolean));
  const names = new Map<string, { name: string; culture: string }>();
  const cultureAt = (x: number, y: number) => {
    let c = findCell(g, x, y);
    if (cul.of[c] < 0) { let best = -1, bd = Infinity; for (const q of neighbours(g, c)) for (const r of [q, ...neighbours(g, q)]) if (cul.of[r] >= 0) { const d = (g.x[r] - x) ** 2 + (g.y[r] - y) ** 2; if (d < bd) { bd = d; best = r; } } if (best >= 0) c = best; }
    return cul.of[c] >= 0 ? cul.list[cul.of[c]] : cul.list[0];
  };
  // a random world (issue #5): islands, lakes and rivers keep Azgaar's names; the rest are named off the name base
  // of the culture whose land they are on, as Azgaar's plain mode names them (a capital gets a short name)
  const worldNames = world ? new NamesGenerator(randomFor(seed, "world-names")) : null;
  const worldName = (f: Feature, base: string): string => {
    let name = givenNames.get(f.id);
    for (let k = 0; k < 12 && (!name || usedNames.has(name)); k++) {
      const word = f.type === "river" || (f.type === "sea" && f.attrs.kind === "lake") ? worldNames!.getWater(base, "chain")
        : f.type === "settlement" && f.attrs.kind === "capital" ? worldNames!.getBaseShort(base) : worldNames!.getBase(base);
      name = f.type === "forest" || f.type === "mountain-range" ? featureName(f.type, word, nameRnd, f.attrs) : word;
    }
    return name!;
  };
  const nameOf = (f: Feature) => {
    if ((!cul.list.length && !world) || f.label || f.type === "label" || f.type === "marker" || f.type === "road" || f.type === "stamp" || f.type === "border" || f.type === "route") return; // stamps, borders and journeys are named only by the author
    const pts = filled.get(f.id)?.points ?? f.points; if (!pts.length) return;
    const at = f.type === "river" ? [pts[pts.length - 2], pts[pts.length - 1]] : labelPoint({ ...f, points: pts, kind: filled.get(f.id)?.kind ?? f.kind });
    if (!at) return;
    const culture = cul.list.length ? cultureAt(at[0], at[1]) : undefined;
    if (world) {
      const name = worldName(f, culture?.base ?? "english"); // no culture: Azgaar's wildlands speak English
      usedNames.add(name);
      names.set(f.id, { name, culture: culture?.name ?? "Wildlands" });
      return;
    }
    if (!culture) return;
    const word = chains.get(culture.sound)!.name(nameRnd, usedNames);
    names.set(f.id, { name: featureName(f.type, word, nameRnd, f.attrs), culture: culture.sound });
  };
  for (const f of m.features) nameOf(f);
  for (const f of features) nameOf(f);
  lap("names", 9);

  // relief: every land cell (drawn or generated), for shading
  const starts: number[] = [0]; const polys: number[] = []; const height: number[] = []; const biome: number[] = [];
  for (let i = 0; i < g.n; i++) {
    if (h[i] < SEA_LEVEL) continue;
    for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) polys.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
    starts.push(polys.length); height.push(h[i]); biome.push(bio.biome[i]);
  }
  lap("relief", 10);
  void handDrawn;
  return { version: GENERATOR_VERSION, features, filled, terrain: { starts: Int32Array.from(starts), polys: Float32Array.from(polys), height: Float32Array.from(height), biome: Uint8Array.from(biome), spacing: g.spacing }, timings, ...(world ? { worldType: world.type, world: world.settings } : {}), graph: g, h, climate: cl, water: w, biomes: bio, cultures: cul, names };
}

/**
 * Seas asked for by name without points (`inner_sea is sea(name="Inner Sea", hint="inside the crescent")`):
 * an area of open water where their hint, region or neighbours put them, so their name is shown there.
 * The hint is read for the names of other features: two of them ("between orvane and kesh") put the sea
 * between them, one ("inside aurelan") at its middle. Else the region, else the open water farthest
 * from land. The area keeps off the cells along the coast, so it never covers land.
 */
function placeNamedSeas(m: MapModel, g: CellGraph, h: Float32Array, w: Water, filled: Map<string, Filled>) {
  const named = m.features.filter((x) => x.type === "sea" && x.kind === "none" && x.attrs.kind !== "lake");
  if (!named.length) return;
  const wet = (i: number) => h[i] < SEA_LEVEL && !w.lake[i];
  // steps from the nearest land, by breadth-first search from every land cell
  const toLand = new Int32Array(g.n).fill(-1); let q: number[] = [];
  for (let i = 0; i < g.n; i++) if (!wet(i)) { toLand[i] = 0; q.push(i); }
  for (let d = 1; q.length; d++) { const next: number[] = []; for (const c of q) for (const n of neighbours(g, c)) if (toLand[n] < 0) { toLand[n] = d; next.push(n); } q = next; }
  const centre = (id: string): [number, number] | null => {
    const p = filled.get(id)?.points ?? m.features.find((f) => f.id === id && f.points.length)?.points; if (!p?.length) return null;
    let sx = 0, sy = 0; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sy += p[i + 1]; } return [sx / (p.length / 2), sy / (p.length / 2)];
  };
  const taken = new Uint8Array(g.n); const S = Math.min(g.width, g.height);
  for (const f of named) {
    // a word of the hint names a feature by its id, its name, or a landmass by its shape ("the crescent")
    const byWord = (word: string) => m.features.find((x) => x.id !== f.id && (x.id === word || x.label.toLowerCase() === word || (x.type === "landmass" && x.attrs.shape === word)))?.id;
    const ids = [...new Set([...(f.attrs.hint ?? "").toLowerCase().matchAll(/[a-z_][\w-]*/g)].map((x) => byWord(x[0])).filter((id): id is string => !!id))];
    const refs = ids.map(centre).filter((c): c is [number, number] => !!c);
    const region = REGION[f.attrs.region ?? ""];
    const at: [number, number] | null = refs.length >= 2 ? [(refs[0][0] + refs[1][0]) / 2, (refs[0][1] + refs[1][1]) / 2] : refs.length === 1 ? refs[0] : region ? [(region[0] / 100) * g.width, (region[1] / 100) * g.height] : null;
    // the start: open water (two cells or more from land) near that point, or the open water farthest from land
    let start = -1, best = Infinity;
    for (let i = 0; i < g.n; i++) {
      if (!wet(i) || toLand[i] < 2 || taken[i]) continue;
      const s = at ? Math.hypot(g.x[i] - at[0], g.y[i] - at[1]) : -toLand[i];
      if (s < best) { best = s; start = i; }
    }
    if (start < 0) continue;
    const R = S * ({ tiny: 0.04, small: 0.07, medium: 0.11, large: 0.16, huge: 0.22 }[f.attrs.size ?? ""] ?? 0.11);
    const mask = new Uint8Array(g.n); const grow = [start]; mask[start] = 1;
    while (grow.length) { const c = grow.pop()!; for (const n of neighbours(g, c)) if (!mask[n] && !taken[n] && wet(n) && toLand[n] >= 2 && Math.hypot(g.x[n] - g.x[start], g.y[n] - g.y[start]) < R) { mask[n] = 1; grow.push(n); } }
    const ring = maskRings(g, mask, 2).sort((a, b) => b.length - a.length)[0];
    if (!ring) continue;
    for (let i = 0; i < g.n; i++) if (mask[i]) taken[i] = 1;
    filled.set(f.id, { kind: "area", points: ring });
  }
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
  return { id: `generated.${type}.${n}`, type, label: "", section: "generated", layer: null, kind: "area", points, rank: type === "landmass" ? defaultRank("landmass", attrs.size) : 3, hidden: false, attrs, line: 0 };
}

/** The model with generated content merged in: requested features get their geometry, new ones are added. */
/**
 * The model with generated content merged in: requested features get their geometry, new ones are added,
 * and overrides of generated features are applied (ADR 0006). An override's `at="x,y"` re-attaches it to
 * the nearest generated feature of the same type (the id only breaks a tie); an override
 * whose target is gone is kept and listed in `orphanOverrides`, never dropped silently.
 */
/** The kinds of generated feature `show:` decides on (ADR 0010) */
const GOVERNED = new Set(Object.values(SHOW_KINDS));

export function withGenerated(m: MapModel, gen: Pick<Generated, "features" | "filled" | "names" | "terrain">): MapModel {
  const named = (f: Feature): Feature => { const nm = gen.names.get(f.id); return nm && !f.label ? { ...f, label: nm.name, attrs: { ...f.attrs, culture: f.attrs.culture ?? nm.culture } } : f; };
  const features = m.features.map((f) => { const x = gen.filled.get(f.id); return named(x ? { ...f, kind: x.kind, points: x.points, filled: true, ...(x.widths ? { widths: x.widths } : {}), ...(x.mapWidths ? { mapWidths: true } : {}) } : { ...f }); });
  // copies: overrides must never change the (possibly cached) generation result itself
  let generated = gen.features.map((f) => named({ ...f, attrs: { ...f.attrs }, points: f.points.slice(), ...(f.parts ? { parts: f.parts.map((p) => p.slice()) } : {}) }));
  const orphans: Stmt[] = [];
  const tolerance = Math.max(m.width, m.height) * 0.02; // 2 % of the map
  for (const o of m.pendingOverrides) {
    const f = matchOverride(o, generated, tolerance);
    if (!f) { orphans.push(o); continue; }
    if (o.form === "delete") { generated = generated.filter((x) => x !== f); continue; }
    applyEdit(f, o);
    f.appliedEdits = [...(f.appliedEdits ?? []), { name: o.name!, at: o.attrs.find((x) => x.key === "at")?.raw.replace(/^"|"$/g, "") ?? "" }];
  }
  // land moved with shift= carries its relief and what was generated on it. Every feature here is a copy
  // (above): the view merges the same authored model more than once, and a shift must apply once.
  // show: (ADR 0010): the generated kinds drawn; a feature's own display= wins
  const shown = new Set((m.show ?? SHOW_DEFAULT).map((k) => SHOW_KINDS[k]).filter(Boolean));
  for (const f of generated) {
    if (f.attrs.display) continue;
    const kind = f.type === "sea" && f.attrs.kind === "lake" ? "lake" : f.type;
    if (GOVERNED.has(kind)) f.hidden = !shown.has(kind);
  }
  const all = [...features, ...generated]; const genSet = new Set(generated);
  const terrain = applyShifts(all, (f) => genSet.has(f) || !!f.filled, gen.terrain);
  return { ...m, features: all, terrain, orphanOverrides: orphans };
}

/** Distance from a point to a feature: 0 inside an area, else to its outline, line or point. */
export interface MatchRule {
  /** Points (settlements, markers) match within this many map units instead of `tolerance`. */
  pointTolerance?: number;
  /** Lines: add this share of the distance from at= to the line's own middle, so of two roads that both pass at=, the one centred there wins. */
  lineMiddleWeight?: number;
  /** Ignore the ends in a line's at= (the M2 rule, for the experiment). */
  middleOnly?: boolean;
}

/**
 * The generated feature an override applies to (ADR 0006, decision 3, as tuned in M3).
 * `at=` is where the feature was when it was edited: one point, or for a line its start, middle and
 * end. Candidates are the features of that type that pass within `tolerance` of the (middle) point.
 * A line with ends in at= is then chosen by how far its own start, middle and end are from them, in
 * either direction; anything else by its distance. The id only breaks a tie. Without at=, the id decides.
 */
export function matchOverride(o: Stmt, generated: Feature[], tolerance: number, rule: MatchRule = {}): Feature | undefined {
  const f = generated.find((x) => x.id === o.name);
  const atRaw = o.attrs.find((x) => x.key === "at")?.raw.replace(/^"|"$/g, "").trim();
  if (!atRaw) return f;
  const at: number[] = [];
  for (const tok of atRaw.split(/\s+/)) { const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(tok); if (!m) return f; at.push(+m[1], +m[2]); }
  const ends = at.length === 6 && !rule.middleOnly;
  const [ax, ay] = at.length === 6 ? [at[2], at[3]] : [at[0], at[1]];
  const type = o.name!.split(".")[1];
  const score = (x: Feature) => {
    const d = distanceTo(x, ax, ay);
    if (d > (x.kind === "point" && rule.pointTolerance !== undefined ? rule.pointTolerance : tolerance)) return Infinity;
    if (x.kind !== "line") return d;
    const p = x.points, n = p.length / 2, i = Math.floor(n / 2) * 2;
    if (ends) {
      const fwd = Math.hypot(p[0] - at[0], p[1] - at[1]) + Math.hypot(p[p.length - 2] - at[4], p[p.length - 1] - at[5]);
      const back = Math.hypot(p[0] - at[4], p[1] - at[5]) + Math.hypot(p[p.length - 2] - at[0], p[p.length - 1] - at[1]);
      return (Math.min(fwd, back) + Math.hypot(p[i] - ax, p[i + 1] - ay)) / 3 + d;
    }
    return rule.lineMiddleWeight ? d + rule.lineMiddleWeight * Math.hypot(p[i] - ax, p[i + 1] - ay) : d;
  };
  let best: Feature | undefined, bd = Infinity;
  for (const x of generated) if (x.type === type) { const d = score(x); if (d < bd) { bd = d; best = x; } }
  if (f && f.type === type && Number.isFinite(score(f)) && score(f) <= bd + 1e-9) best = f; // the id breaks a tie, never reaches past the tolerance
  return best;
}

export function distanceTo(f: Feature, x: number, y: number): number {
  if (f.kind === "point") return Math.hypot(f.points[0] - x, f.points[1] - y);
  if (f.kind === "area") { if (pointInPolygon(x, y, f.points)) return 0; return distanceToLine(x, y, [...f.points, f.points[0], f.points[1]]); }
  return distanceToLine(x, y, f.points);
}

