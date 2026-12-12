// A region of a generated world (ADR 0011, issue #12): the world's part, drawn again at finer detail. The way is
// Azgaar's "submap" tool (resample.ts, MIT; notice in THIRD-PARTY-NOTICES.md): a finer grid takes its heights from
// the parent's cells, and what the parent has there (rivers, towns, roads, states, provinces, cultures, religions,
// markers) is put back on top in the same places. Written for Zyx Maps: the parent comes as its features and
// terrain (its snapshot as shown), not as Azgaar's grid and pack, and the coast and lake shores are traced again on
// the finer grid, bent by smooth noise by up to about a third of a parent cell, so they gain detail and stay close
// to the parent's. Engine code: no Obsidian, no DOM.
import type { Feature, MapModel, Terrain } from "../model/map.ts";
import { buildGraph, findCell, neighbours, type CellGraph } from "./graph.ts";
import { randomFor } from "./random.ts";
import { LINE_TYPES, POINT_TYPES, REALM_TYPES, type ParentPart } from "./parent-part.ts";
export type { ParentPart } from "./parent-part.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import { chaikin, components, maskRings } from "./coast.ts";
import { fbm } from "./noise.ts";
import { BIOMES, forestKindOf } from "./biomes.ts";
import { featureName } from "./names.ts";
import { NamesGenerator } from "./world/names.ts";
import { Relief } from "./world/relief.ts";
import type { World } from "./world/context.ts";
import { pointInPolygon } from "../geometry/polygon.ts";
import { labelPoint } from "../model/map.ts";
import { GENERATOR_VERSION } from "./pipeline.ts";
import type { GenResult } from "./result.ts";

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Outlines of masked cells, smoothed for a region: the edges of small jittered cells zigzag, and corner cutting alone
 * keeps the zigzag, so each point is first pulled towards its neighbours (a ring touching the map's edge keeps its
 * points there), then the corners are cut.
 */
function softRings(g: CellGraph, mask: Uint8Array, passes = 2): number[][] {
  return maskRings(g, mask, 0).map((r) => {
    let p = r; const n = p.length / 2;
    const edge = (i: number) => p[2 * i] <= 0.01 || p[2 * i] >= g.width - 0.01 || p[2 * i + 1] <= 0.01 || p[2 * i + 1] >= g.height - 0.01;
    for (let k = 0; k < passes; k++) {
      const q = p.slice();
      for (let i = 0; i < n; i++) {
        if (edge(i)) continue;
        const a = (i + n - 1) % n, b = (i + 1) % n;
        q[2 * i] = (p[2 * a] + 2 * p[2 * i] + p[2 * b]) / 4; q[2 * i + 1] = (p[2 * a + 1] + 2 * p[2 * i + 1] + p[2 * b + 1]) / 4;
      }
      p = q;
    }
    return chaikin(p, 2).map(r1);
  });
}

/** Polygons with their boxes, for many point-in-polygon tests */
class Shapes {
  private items: { f: Feature; p: number[]; b: [number, number, number, number] }[] = [];
  constructor(fs: Feature[]) {
    for (const f of fs) for (const p of f.parts ?? [f.points]) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      this.items.push({ f, p, b: [x0, y0, x1, y1] });
    }
  }
  /** The first feature with a part holding the point, or null */
  at(x: number, y: number): Feature | null {
    for (const it of this.items) if (x >= it.b[0] && x <= it.b[2] && y >= it.b[1] && y <= it.b[3] && pointInPolygon(x, y, it.p)) return it.f;
    return null;
  }
}

/** Nearest-cell lookups over the parent's land cells */
class Cells {
  private buckets = new Map<number, number[]>();
  private part: ParentPart; private size: number;
  constructor(part: ParentPart, size: number) {
    this.part = part; this.size = size;
    for (let i = 0; i < part.x.length; i++) { const k = this.key(part.x[i], part.y[i]); const b = this.buckets.get(k); if (b) b.push(i); else this.buckets.set(k, [i]); }
  }
  private key(x: number, y: number) { return Math.floor(x / this.size) * 100003 + Math.floor(y / this.size); }
  /** The parent cells within `r` of a point, with their distances */
  near(x: number, y: number, r: number): [number, number][] {
    const out: [number, number][] = []; const cx = Math.floor(x / this.size), cy = Math.floor(y / this.size), reach = Math.ceil(r / this.size);
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cy - reach; j <= cy + reach; j++) for (const c of this.buckets.get(i * 100003 + j) ?? []) {
      const d = Math.hypot(this.part.x[c] - x, this.part.y[c] - y); if (d <= r) out.push([c, d]);
    }
    return out;
  }
  nearest(x: number, y: number): number {
    for (let r = this.size; r < this.size * 16; r *= 2) { const n = this.near(x, y, r); if (n.length) return n.reduce((a, b) => (b[1] < a[1] ? b : a))[0]; }
    return -1;
  }
}

/**
 * A region map of a generated world (ADR 0011): the parent's land at finer detail, with the parent's rivers, towns,
 * roads, realms and markers. The seed changes only the small detail: the bends of the coast, the forests and the
 * hills.
 */
export function generateRegion(m: MapModel, part: ParentPart, cells = 12000): GenResult {
  const timings: Record<string, number> = {}; let t = performance.now();
  const lap = (name: string) => { const now = performance.now(); timings[name] = now - t; t = now; };
  const seed = m.seed;
  const g = buildGraph(m.width, m.height, cells, randomFor(seed, "graph"));
  const S = part.spacing; // a parent cell, in region units
  const pf = part.features;
  const of = (type: string) => pf.filter((f) => f.type === type);
  const lands = new Shapes(of("landmass"));
  const lakes = new Shapes(of("sea").filter((f) => f.attrs.kind === "lake"));
  const parentCells = new Cells(part, S);
  lap("graph");

  // 1. land and water: the parent's coast and lake shores, sampled through smooth noise so they bend at the finer
  // grid's scale (domain warping); a bend reaches up to about a third of a parent cell
  const A = S * 0.35, fq = 1 / (S * 0.9);
  const wx = new Float64Array(g.n), wy = new Float64Array(g.n);
  const land = new Uint8Array(g.n), lake = new Uint8Array(g.n);
  const landOf = new Array<Feature | null>(g.n).fill(null), lakeOf = new Array<Feature | null>(g.n).fill(null);
  for (let i = 0; i < g.n; i++) {
    const x = g.x[i], y = g.y[i];
    wx[i] = x + A * (fbm(x * fq, y * fq, seed + 11, 3) - 0.5) * 2.4;
    wy[i] = y + A * (fbm(x * fq, y * fq, seed + 29, 3) - 0.5) * 2.4;
    const L = lands.at(wx[i], wy[i]); if (!L) continue;
    const W = lakes.at(wx[i], wy[i]);
    if (W) { lake[i] = 1; lakeOf[i] = W; } else { land[i] = 1; landOf[i] = L; }
  }
  // towns and the middle of every river stay on land: a bend of the coast never puts a port in the sea
  let last = 0; const near = (x: number, y: number) => (last = findCell(g, x, y, last));
  for (const f of pf) if (f.type === "settlement" && f.kind === "point") {
    const c = near(f.points[0], f.points[1]);
    if (!land[c]) { land[c] = 1; lake[c] = 0; landOf[c] = lands.at(f.points[0], f.points[1]) ?? landOf[neighbours(g, c).find((q) => !!landOf[q]) ?? c]; }
  }
  lap("coasts");

  // 2. heights: the parent's cells near each cell, weighted by distance, with a little detail of their own
  const h = new Float32Array(g.n);
  for (let i = 0; i < g.n; i++) {
    if (!land[i]) { h[i] = lake[i] ? SEA_LEVEL - 2 : 8; continue; }
    const nb = parentCells.near(wx[i], wy[i], S * 1.5);
    let v: number;
    if (nb.length) { let s = 0, ws = 0; for (const [c, d] of nb) { const w = 1 / (d * d + S * S * 0.05); s += part.h[c] * w; ws += w; } v = s / ws; }
    else { const c = parentCells.nearest(wx[i], wy[i]); v = c >= 0 ? part.h[c] : SEA_LEVEL + 2; }
    v += (fbm(g.x[i] * fq * 2, g.y[i] * fq * 2, seed + 47, 3) - 0.5) * 8;
    h[i] = Math.max(SEA_LEVEL + 0.5, Math.min(100, v));
  }
  // biomes: the parent's nearest cell, through the same bends, so a forest's edge is not a parent cell's
  const biome = new Uint8Array(g.n);
  for (let i = 0; i < g.n; i++) if (land[i]) { const c = parentCells.nearest(wx[i], wy[i]); biome[i] = c >= 0 ? part.biome[c] : 0; }
  lap("heights");

  const features: Feature[] = [];
  const gen = (type: string, id: string, kind: Feature["kind"], points: number[], attrs: Record<string, string>, label = "", rank = 3): Feature =>
    ({ id, type, label, section: "generated", layer: null, kind, points, rank, hidden: false, attrs, line: 0 });
  // 3. land and lakes as outlines, each named as the parent's land or lake it comes from
  const outlines = (mask: Uint8Array, owner: (Feature | null)[], type: string, extra: Record<string, string>) => {
    const comp = components(g, mask); const used = new Map<string, number>();
    const groups: number[][] = Array.from({ length: comp.count }, () => []);
    for (let i = 0; i < g.n; i++) if (comp.id[i] >= 0) groups[comp.id[i]].push(i);
    groups.sort((a, b) => b.length - a.length || a[0] - b[0]);
    let n = 0;
    for (const cs of groups) {
      const mk = new Uint8Array(g.n); for (const c of cs) mk[c] = 1;
      const rings = softRings(g, mk).sort((a, b) => b.length - a.length); if (!rings.length) continue;
      const votes = new Map<Feature, number>(); for (const c of cs) { const o = owner[c]; if (o) votes.set(o, (votes.get(o) ?? 0) + 1); }
      const from = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
      // the largest piece of a parent's land keeps its name; smaller pieces of it (islets the bends cut off) go unnamed
      const first = from && !used.has(from.id); if (from) used.set(from.id, (used.get(from.id) ?? 0) + 1);
      const attrs = { ...(from?.attrs ?? {}), ...extra };
      features.push(gen(type, `generated.${type}.${++n}`, "area", rings[0], attrs, first ? from!.label : "", from?.rank ?? 2));
    }
  };
  outlines(land, landOf, "landmass", {});
  outlines(lake, lakeOf, "sea", { kind: "lake" });
  for (const f of of("sea")) if (f.attrs.kind !== "lake" && f.label) features.push({ ...f, section: "generated" }); // named seas: their names stay where they were
  lap("outlines");

  // 4. the parent's rivers and roads, clipped and scaled, and its towns and markers
  for (const f of pf) if (LINE_TYPES.includes(f.type) || POINT_TYPES.includes(f.type)) features.push({ ...f, section: "generated", attrs: { ...f.attrs } });
  const riverCell = new Uint8Array(g.n);
  for (const f of of("river")) for (let k = 0; k + 1 < f.points.length; k += 2) { const c = near(f.points[k], f.points[k + 1]); riverCell[c] = 1; }

  // 5. states, provinces, cultures, religions and hand-drawn regions: each land cell belongs to the parent's realm at
  // its centre; cells the parent's coast leaves out take a neighbour's
  for (const type of REALM_TYPES) {
    const realms = of(type); if (!realms.length) continue;
    const shapes = new Shapes(realms);
    const owner = new Array<Feature | null>(g.n).fill(null);
    for (let i = 0; i < g.n; i++) if (land[i]) owner[i] = shapes.at(g.x[i], g.y[i]);
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (let i = 0; i < g.n; i++) if (land[i] && !owner[i]) { const q = neighbours(g, i).find((c) => !!owner[c]); if (q !== undefined) { owner[i] = owner[q]; changed = true; } }
      if (!changed) break;
    }
    for (const r of realms) {
      const mk = new Uint8Array(g.n); let count = 0; for (let i = 0; i < g.n; i++) if (owner[i] === r) { mk[i] = 1; count++; }
      if (count < 3) continue;
      const rings = softRings(g, mk, 1).sort((a, b) => b.length - a.length).filter((x, k) => !k || x.length >= 12);
      features.push({ ...r, section: "generated", attrs: { ...r.attrs }, points: rings[0], ...(rings.length > 1 ? { parts: rings } : { parts: undefined }) });
    }
  }
  lap("realms");

  // 6. forests: where the parent's biomes grow trees, away from the shore; named in the speech of their culture
  const cultures = new Shapes(features.filter((f) => f.type === "culture"));
  const names = new NamesGenerator(randomFor(seed, "region-names")); const nameRnd = randomFor(seed, "region-forests");
  const forestMask = new Uint8Array(g.n);
  const shore = (i: number) => neighbours(g, i).some((q) => !land[q]);
  for (let i = 0; i < g.n; i++) if (land[i] && BIOMES[biome[i]]?.forest && !shore(i)) forestMask[i] = 1;
  const fc = components(g, forestMask); const groups: number[][] = Array.from({ length: fc.count }, () => []);
  for (let i = 0; i < g.n; i++) if (fc.id[i] >= 0) groups[fc.id[i]].push(i);
  groups.sort((a, b) => b.length - a.length || a[0] - b[0]);
  let nForest = 0;
  for (const cs of groups) {
    if (cs.length < 16) break;
    const mk = new Uint8Array(g.n); for (const c of cs) mk[c] = 1;
    const r = softRings(g, mk).sort((a, b) => b.length - a.length)[0]; if (!r) continue;
    const kinds = new Map<string, number>(); for (const c of cs) { const k = forestKindOf(biome[c]); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    const f = gen("forest", `generated.forest.${++nForest}`, "area", r, { kind: [...kinds].sort((a, b) => b[1] - a[1])[0][0] });
    const at = labelPoint(f); const culture = at ? cultures.at(at[0], at[1]) : null;
    if (culture?.attrs.language) { try { f.label = featureName("forest", names.getBase(culture.attrs.language), nameRnd); } catch { /* a name list this version lacks: unnamed */ } }
    features.push(f);
  }
  lap("forests");

  // 7. relief icons: Azgaar's rules on the finer cells; snow where the parent has snowy peaks nearby
  const snowy: number[] = []; for (const f of of("stamp")) snowy.push(...f.points);
  const snowAt = (x: number, y: number) => { for (let k = 0; k < snowy.length; k += 2) if (Math.hypot(snowy[k] - x, snowy[k + 1] - y) < S * 1.5) return true; return false; };
  // icons sized and spaced for half a parent cell, not for the finer cells: at those they would carpet the uplands
  const icons = Relief.generate(reliefWorld(g, h, riverCell, (i) => (snowAt(g.x[i], g.y[i]) ? -5 : 10), Math.max(g.spacing, S / 2)), randomFor(seed, "relief"));
  const RELIEF_SYMBOL: Record<string, string> = { mountSnow: "snowy-mountain", mount: "mountain", hill: "hill" };
  const iconGroups = new Map<string, number[]>();
  for (const r of icons) {
    const size = Math.max(4, Math.round(r.s / 4) * 4); const key = RELIEF_SYMBOL[r.type] + "|" + size;
    const list = iconGroups.get(key) ?? []; iconGroups.set(key, list); list.push(r1(r.x + r.s / 2), r1(r.y + r.s));
  }
  let nStamp = 0;
  for (const [key, points] of iconGroups) { const [symbol, size] = key.split("|"); features.push(gen("stamp", `generated.stamp.${++nStamp}`, "points", points, { symbol, size })); }
  lap("relief");

  // 8. the land cells, for shading and the biome colours
  const starts: number[] = [0]; const polys: number[] = []; const height: number[] = []; const bio: number[] = [];
  for (let i = 0; i < g.n; i++) {
    if (!land[i]) continue;
    for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) polys.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
    starts.push(polys.length); height.push(h[i]); bio.push(biome[i]);
  }
  const terrain: Terrain = { starts: Int32Array.from(starts), polys: Float32Array.from(polys), height: Float32Array.from(height), biome: Uint8Array.from(bio), spacing: g.spacing };
  lap("terrain");
  return { version: GENERATOR_VERSION, features, filled: new Map(), names: new Map(), terrain, timings };
}

/** Just enough of Azgaar's World for his relief rules (relief.ts) on our cell graph */
function reliefWorld(g: CellGraph, h: Float32Array, river: Uint8Array, temp: (i: number) => number, spacing: number): World {
  const n = g.n; const v: number[][] = []; const p: [number, number][] = [];
  for (let i = 0; i < g.vx.length; i++) p.push([g.vx[i], g.vy[i]]);
  for (let i = 0; i < n; i++) v.push(Array.from(g.cellVerts.subarray(g.cellStart[i], g.cellStart[i + 1])));
  const t = new Int8Array(n); for (let i = 0; i < n; i++) if (h[i] >= 71) t[i] = temp(i);
  return {
    grid: { spacing, cells: { temp: t } },
    pack: { cells: { i: Uint32Array.from({ length: n }, (_, i) => i), h: Uint8Array.from(h, (x) => Math.round(x)), r: Uint16Array.from(river), g: Uint32Array.from({ length: n }, (_, i) => i), v }, vertices: { p } },
  } as unknown as World;
}
