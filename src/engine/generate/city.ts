// City generation (M6, G5): districts, a wall with gates, and streets, inside the land and around the
// rivers a city map inherits from its parent. Written for Zyx Maps from the usual idea of such generators
// (a Voronoi diagram, small cells in the middle: the inner ones become wards inside a wall, their edges
// streets); no code is taken from any of them. Engine code: no Obsidian, no DOM.
//
// What the file says is kept: districts the author drew stay as drawn; districts named without points
// (`docks is district(kind=harbour, hint="south bank, at the river mouth")`) are placed by their hint; a
// wall without points (`wall is wall(gates=4)`) is drawn around the old town; `generate district(count=5)`
// and `generate road(kind=street, count=80)` add districts and streets.
import pc from "polygon-clipping";
import type { Feature, MapModel, Terrain } from "../model/map.ts";
import { defaultRank } from "../model/map.ts";
import { graphFromPoints, neighbours, type CellGraph } from "./graph.ts";
import { randomFor, hashString, type Random } from "./random.ts";
import { NameChain, SOUNDS } from "./names.ts";
import { pointInPolygon } from "../geometry/polygon.ts";
import { distanceToLine } from "../geometry/line.ts";
import { clipRing } from "../geometry/clip.ts";
import { strokeShape } from "../geometry/brush.ts";
import { GENERATOR_VERSION, type Filled } from "./pipeline.ts";
import { townRiverWidth } from "../style.ts";
import type { GenResult } from "./result.ts";

type Ring = [number, number][];
const toRing = (p: number[]): Ring => { const r: Ring = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); if (r.length) r.push([r[0][0], r[0][1]]); return r; };
const flat = (r: Ring): number[] => { const out: number[] = []; for (let i = 0; i < r.length - 1; i++) out.push(Math.round(r[i][0] * 10) / 10, Math.round(r[i][1] * 10) / 10); return out; };
const ringArea = (r: Ring) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a / 2); };
const largest = (m: Ring[][]): Ring | null => { let best: Ring | null = null, ba = 0; for (const poly of m) { const a = ringArea(poly[0]); if (a > ba) { ba = a; best = poly[0]; } } return best; };


interface Patch { cell: number; poly: Ring[][]; inner: boolean; land: boolean; district: number }

/** Where an authored district without points goes, from words in its hint. */
function hintScore(hint: string, x: number, y: number, ctx: { riverY: (x: number) => number | null; riverX: (y: number) => number | null; mouth: [number, number] | null; river: number[] | null; center: [number, number]; coastD: (x: number, y: number) => number; size: number }): number {
  const h = hint.toLowerCase(); let s = -Math.hypot(x - ctx.center[0], y - ctx.center[1]) / ctx.size * 0.3; // near the middle, by default
  const ry = ctx.riverY(x);
  if (ry !== null && /north bank|north of the river/.test(h)) s += y < ry ? 1 : -2;
  if (ry !== null && /south bank|south of the river/.test(h)) s += y > ry ? 1 : -2;
  const rx = ctx.riverX(y);
  if (rx !== null && /west bank|west of the river/.test(h)) s += x < rx ? 1 : -2;
  if (rx !== null && /east bank|east of the river/.test(h)) s += x > rx ? 1 : -2;
  if (ctx.mouth && /mouth|harbour|harbor|port|quay|dock/.test(h)) s -= Math.hypot(x - ctx.mouth[0], y - ctx.mouth[1]) / ctx.size * 3;
  if (/coast|sea|shore|harbour|harbor|dock/.test(h)) s -= ctx.coastD(x, y) / ctx.size * 2;
  if (ctx.river && /between|bridge|river/.test(h)) s -= distanceToLine(x, y, ctx.river) / ctx.size * 3;
  if (/centre|center|middle|heart/.test(h)) s -= Math.hypot(x - ctx.center[0], y - ctx.center[1]) / ctx.size * 3;
  if (/edge|outside|outer|beyond/.test(h)) s += Math.hypot(x - ctx.center[0], y - ctx.center[1]) / ctx.size * 2;
  return s;
}

const KIND_NAME: Record<string, (w: string) => string> = {
  market: (w) => `${w} Market`, temple: (w) => `${w} Close`, harbour: (w) => `${w} Docks`, noble: (w) => `${w} Hill`, slums: (w) => `${w} End`,
  craft: (w) => `${w} Row`, residential: (w) => `${w} Ward`, farmland: (w) => `${w} Fields`, castle: (w) => `${w} Keep`,
};

/**
 * polygon-clipping throws now and then on nearly degenerate input ("Unable to complete output ring"):
 * try again with every coordinate on a 0.01 grid, and if that fails too, use `fallback` (the piece is
 * left as it was, or left out), so one awkward cell never stops a whole city.
 */
const snap = (g: unknown): unknown => (Array.isArray(g) ? g.map(snap) : typeof g === "number" ? Math.round(g * 100) / 100 : g);
function safePc(op: "union" | "intersection" | "difference", fallback: Ring[][], ...geoms: unknown[]): Ring[][] {
  const run = (gs: unknown[]) => (pc[op] as unknown as (...a: unknown[]) => Ring[][])(...gs);
  try { return run(geoms); } catch { try { return run(geoms.map(snap)); } catch { return fallback; } }
}

export function generateCity(m: MapModel): GenResult {
  const t0 = performance.now();
  const W = m.width, H = m.height, S = Math.min(W, H);
  const rnd = randomFor(m.seed, "city");
  const land = m.features.filter((f) => f.type === "landmass" && f.kind === "area");
  const water = m.features.filter((f) => f.type === "sea" && f.kind === "area");
  const rivers = m.features.filter((f) => f.type === "river" && f.kind === "line");
  const onLand = (x: number, y: number) => (land.length === 0 || land.some((f) => pointInPolygon(x, y, f.points))) && !water.some((f) => pointInPolygon(x, y, f.points));
  // distance to the nearest water edge (the coast where land ends), for the centre and harbour hints
  const coastLines = land.map((f) => [...f.points, f.points[0], f.points[1]]);
  const coastD = (x: number, y: number) => { let d = Infinity; for (const l of coastLines) d = Math.min(d, distanceToLine(x, y, l)); for (const r of rivers) d = Math.min(d, distanceToLine(x, y, r.points) * 2); return d; };

  // 1. the centre: towards the districts the author drew (else the middle of the map); on the river if
  // there is one (a city grows at its crossing), else on land a little away from water
  const drawnD = m.features.filter((f) => f.type === "district" && f.section !== "generated" && f.kind === "area");
  let focus: [number, number] = [W / 2, H / 2];
  // a city of a generated world's town (ADR 0011): the town, hidden in the inherited section, is its middle
  const town = m.features.filter((f) => f.type === "settlement" && f.section === "inherited" && f.kind === "point")
    .sort((a, b) => Math.hypot(a.points[0] - W / 2, a.points[1] - H / 2) - Math.hypot(b.points[0] - W / 2, b.points[1] - H / 2))[0];
  if (town) focus = [town.points[0], town.points[1]];
  if (drawnD.length) { let sx = 0, sy = 0, k = 0; for (const f of drawnD) for (let i = 0; i < f.points.length; i += 2) { sx += f.points[i]; sy += f.points[i + 1]; k++; } focus = [sx / k, sy / k]; }
  let center: [number, number] = focus, bestC = Infinity;
  for (let gx = 0.1; gx <= 0.9; gx += 0.02) for (let gy = 0.1; gy <= 0.9; gy += 0.02) {
    const x = gx * W, y = gy * H; if (!onLand(x, y) && !(rivers.length && land.some((f) => pointInPolygon(x, y, f.points)))) continue;
    const toRiver = rivers.length ? Math.min(...rivers.map((r) => distanceToLine(x, y, r.points))) : 0;
    const d = Math.hypot(x - focus[0], y - focus[1]) + (rivers.length ? toRiver * 1.5 : Math.max(0, S * 0.12 - coastD(x, y)) * 4);
    if (d < bestC) { bestC = d; center = [x, y]; }
  }
  const Rw = S * 0.24; // the wall's radius

  // 2. cells: small inside the wall, larger outside
  const pts: number[] = []; const minIn = Rw * 0.16, spacingOut = S / 8;
  const far = (x: number, y: number, d: number) => { for (let i = 0; i < pts.length; i += 2) if ((pts[i] - x) ** 2 + (pts[i + 1] - y) ** 2 < d * d) return false; return true; };
  for (let k = 0; k < 2000 && pts.length < 260; k++) {
    const a = rnd() * Math.PI * 2, r = Rw * 1.25 * Math.pow(rnd(), 0.65); const x = center[0] + r * Math.cos(a), y = center[1] + r * Math.sin(a);
    if (x > 0 && y > 0 && x < W && y < H && far(x, y, minIn)) pts.push(x, y);
  }
  for (let y = spacingOut / 2; y < H; y += spacingOut) for (let x = spacingOut / 2; x < W; x += spacingOut) {
    const jx = x + (rnd() - 0.5) * spacingOut * 0.6, jy = y + (rnd() - 0.5) * spacingOut * 0.6;
    if (Math.hypot(jx - center[0], jy - center[1]) > Rw * 1.35 && far(jx, jy, spacingOut * 0.5)) pts.push(jx, jy);
  }
  const g = graphFromPoints(W, H, pts, spacingOut);

  // 3. patches: cells cut to the land, and away from the rivers
  const box: Ring = [[0, 0], [W, 0], [W, H], [0, H], [0, 0]];
  const landPolys = land.map((f) => [toRing(f.points)]);
  const landUnion: Ring[][] = landPolys.length ? safePc("intersection", landPolys, [box], safePc("union", landPolys, ...landPolys)) : [[box]];
  let waterCut: Ring[][] = [];
  for (const f of water) waterCut = safePc("union", waterCut, waterCut, [toRing(f.points)]);
  for (const r of rivers) waterCut = safePc("union", waterCut, waterCut, strokeShape(r.points, townRiverWidth(m, r) / 2));
  const patches: Patch[] = [];
  for (let i = 0; i < g.n; i++) {
    const cellPts: number[] = []; for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) cellPts.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
    const clipped = clipRing(cellPts, [0, 0, W, H]); if (clipped.length < 6) { patches.push({ cell: i, poly: [], inner: false, land: false, district: -1 }); continue; }
    let poly = safePc("intersection", [], [toRing(clipped)], landUnion);
    if (waterCut.length && poly.length) poly = safePc("difference", poly, poly, waterCut);
    const isLand = poly.length > 0 && poly.reduce((a, p) => a + ringArea(p[0]), 0) > ringArea(toRing(clipped)) * 0.25;
    patches.push({ cell: i, poly, inner: isLand && (Math.hypot(g.x[i] - center[0], g.y[i] - center[1]) < Rw || drawnD.some((f) => pointInPolygon(g.x[i], g.y[i], f.points))), land: isLand, district: -1 });
  }

  // 4. districts: the author's first (drawn ones keep their cells; named ones are placed by their hint), then the generated ones
  const river0 = rivers[0]?.points ?? null;
  const riverY = (x: number): number | null => { if (!river0) return null; let best: number | null = null, bd = Infinity; for (let i = 0; i + 3 < river0.length; i += 2) { const ax = river0[i], ay = river0[i + 1], bx = river0[i + 2], by = river0[i + 3]; if ((x - ax) * (x - bx) <= 0 && ax !== bx) { const y = ay + ((by - ay) * (x - ax)) / (bx - ax); const d = Math.abs(x - ax); if (d < bd) { bd = d; best = y; } } } return best; };
  const mouth: [number, number] | null = river0 ? (() => { const a: [number, number] = [river0[0], river0[1]], b: [number, number] = [river0[river0.length - 2], river0[river0.length - 1]]; return coastD(...a) < coastD(...b) ? a : b; })() : null;
  // the same across the other axis: x of the river at a given y, for east and west banks
  const riverX = (y: number): number | null => { if (!river0) return null; let best: number | null = null, bd = Infinity; for (let i = 0; i + 3 < river0.length; i += 2) { const ax = river0[i], ay = river0[i + 1], bx = river0[i + 2], by = river0[i + 3]; if ((y - ay) * (y - by) <= 0 && ay !== by) { const x = ax + ((bx - ax) * (y - ay)) / (by - ay); const d = Math.abs(y - ay); if (d < bd) { bd = d; best = x; } } } return best; };
  const ctx = { riverY, riverX, mouth, river: river0, center, coastD, size: S };
  type District = { id: string | null; kind: string; hint: string; seeds: number[]; drawn: boolean };
  const districts: District[] = [];
  const authored = m.features.filter((f) => f.type === "district" && f.section !== "generated");
  for (const f of authored) {
    if (f.kind === "area") { // drawn: its cells are its own, and no generated district takes them
      const d = districts.push({ id: f.id, kind: f.attrs.kind ?? "residential", hint: "", seeds: [], drawn: true }) - 1;
      for (const p of patches) if (p.land && pointInPolygon(g.x[p.cell], g.y[p.cell], f.points)) p.district = d;
    } else districts.push({ id: f.id, kind: f.attrs.kind ?? "residential", hint: `${f.attrs.hint ?? ""} ${f.attrs.kind ?? ""}`, seeds: [], drawn: false });
  }
  const wanted = m.generate.filter((x) => x.type === "district").reduce((a, x) => a + Math.max(0, Math.min(20, Number(x.attrs.count ?? 3))), 0);
  const have = new Set(districts.map((d) => d.kind));
  const KINDS = ["market", "temple", "craft", "residential", "craft", "residential", "noble", "residential"];
  for (let k = 0, i = 0; k < wanted; i++) { const kind = KINDS[i % KINDS.length]; if (i < KINDS.length && have.has(kind) && kind !== "residential" && kind !== "craft") continue; districts.push({ id: null, kind, hint: kind === "market" ? "centre" : kind === "noble" ? "" : "", seeds: [], drawn: false }); k++; }
  const free = () => patches.filter((p) => p.inner && p.district < 0);
  // seeds: the best free cell for each district by its hint; generated ones spread out from the rest
  for (let d = 0; d < districts.length; d++) {
    const D = districts[d]; if (D.drawn) continue;
    const cand = free(); if (!cand.length) break;
    const taken = patches.filter((p) => p.district >= 0);
    let best = cand[0], bs = -Infinity;
    for (const p of cand) {
      const x = g.x[p.cell], y = g.y[p.cell];
      const s = D.hint.trim() ? hintScore(D.hint, x, y, ctx) : Math.min(...taken.map((q) => Math.hypot(g.x[q.cell] - x, g.y[q.cell] - y)), S) / S + rnd() * 0.05;
      if (s > bs) { bs = s; best = p; }
    }
    best.district = d; D.seeds.push(best.cell);
  }
  // grow the undrawn districts over the free inner cells, a ring at a time (so they stay about the same size)
  const byCell = new Map(patches.map((p) => [p.cell, p]));
  // a river is a district's edge: growth never steps from one bank to the other
  const crossesRiver = (a: number, b: number) => {
    const ax = g.x[a], ay = g.y[a], bx = g.x[b], by = g.y[b];
    const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
    for (const r of rivers) for (let i = 0; i + 3 < r.points.length; i += 2) {
      const cx = r.points[i], cy = r.points[i + 1], dx = r.points[i + 2], dy = r.points[i + 3];
      if (side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by)) return true;
    }
    return false;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (let d = 0; d < districts.length; d++) {
      if (districts[d].drawn) continue;
      const mine = patches.filter((p) => p.district === d);
      for (const p of mine) for (const q of neighbours(g, p.cell)) { const pq = byCell.get(q)!; if (pq.inner && pq.district < 0 && !crossesRiver(p.cell, q)) { pq.district = d; changed = true; break; } }
    }
  }
  // inner cells no district reached (cut off by a river or a drawn district): a ward of their own when
  // three cells or more hang together, else the district of a neighbour on the same bank
  for (const p of patches) {
    if (!p.inner || p.district >= 0) continue;
    const group = [p]; const seen = new Set([p.cell]);
    for (let k = 0; k < group.length; k++) for (const q of neighbours(g, group[k].cell)) { const pq = byCell.get(q)!; if (!seen.has(q) && pq.inner && pq.district < 0 && !crossesRiver(group[k].cell, q)) { seen.add(q); group.push(pq); } }
    let d: number;
    if (group.length >= 3) d = districts.push({ id: null, kind: "residential", hint: "", seeds: [p.cell], drawn: false }) - 1;
    else { d = -1; for (const c of group) for (const q of neighbours(g, c.cell)) { const pq = byCell.get(q)!; if (d < 0 && pq.district >= 0 && !districts[pq.district].drawn && !crossesRiver(c.cell, q)) d = pq.district; } }
    if (d >= 0) for (const c of group) c.district = d;
  }
  // outside the wall: suburbs near it, farmland beyond (a district per side of the city)
  const outside: number[] = [];
  for (const p of patches) if (p.land && !p.inner && p.district < 0) {
    const dd = Math.hypot(g.x[p.cell] - center[0], g.y[p.cell] - center[1]);
    const sector = Math.floor(((Math.atan2(g.y[p.cell] - center[1], g.x[p.cell] - center[0]) + Math.PI) / (Math.PI * 2)) * 4) % 4;
    const key = dd < Rw * 1.55 ? `slums ${sector % 2}` : `farmland ${sector}`;
    let d = districts.findIndex((D) => D.hint === key); if (d < 0) { d = districts.push({ id: null, kind: key.split(" ")[0], hint: key, seeds: [], drawn: false }) - 1; outside.push(d); }
    p.district = d;
  }

  // 5. the wall: around the inner cells, broken where it meets water
  const innerPolys = patches.filter((p) => p.inner).map((p) => { const c: number[] = []; for (let k = g.cellStart[p.cell]; k < g.cellStart[p.cell + 1]; k++) c.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]); return [toRing(c)]; });
  const innerUnion = innerPolys.length ? safePc("union", [], ...innerPolys) : [];
  const wallRing = largest(innerUnion);
  const wallPts = wallRing ? wallRing.slice(0, -1) : [];
  const wet = (x: number, y: number) => !onLand(x, y) || (waterCut.length > 0 && waterCut.some((poly) => pointInPolygon(x, y, poly[0].flat())));
  // the longest run of the ring that stays on land
  let wallLine: number[] = [];
  if (wallPts.length > 3) {
    const n = wallPts.length; const dry = wallPts.map((p, i) => { const q = wallPts[(i + 1) % n]; return onLand((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) && onLand(p[0], p[1]) && onLand(q[0], q[1]); });
    const start = dry.findIndex((d, i) => d && !dry[(i - 1 + n) % n]);
    if (start < 0 && dry.every(Boolean)) wallLine = [...wallPts.flat(), wallPts[0][0], wallPts[0][1]];
    else if (start >= 0) {
      let bestRun: number[] = [];
      for (let s0 = 0; s0 < n; s0++) {
        if (!dry[s0] || dry[(s0 - 1 + n) % n]) continue;
        const run: number[] = [wallPts[s0][0], wallPts[s0][1]];
        for (let k = s0; dry[k % n] && run.length / 2 <= n; k++) run.push(wallPts[(k + 1) % n][0], wallPts[(k + 1) % n][1]);
        if (run.length > bestRun.length) bestRun = run;
      }
      wallLine = bestRun;
    }
  }
  const wallF = m.features.find((f) => f.type === "wall" && f.section !== "generated" && f.kind === "none");
  // the roads that come in from the parent (ADR 0011): a gate faces each, where it meets the map's edge
  const edgeE = S * 0.01;
  const roadIn: number[] = [];
  for (const f of m.features) {
    if (f.type !== "road" || f.section !== "inherited" || f.kind !== "line") continue;
    for (const [x, y] of [[f.points[0], f.points[1]], [f.points[f.points.length - 2], f.points[f.points.length - 1]]]) {
      if (Math.min(x, y, W - x, H - y) > edgeE) continue;
      const a = Math.atan2(y - center[1], x - center[0]);
      if (!roadIn.some((b) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.45)) roadIn.push(a);
    }
  }
  const gates = Math.max(1, Math.min(8, Number(wallF?.attrs.gates ?? (roadIn.length || 4))));
  // a town without walls (its line says walls=no or has no walls=) has none, unless the file asks for one
  const walled = !!wallF || !town || town.attrs.walls === "yes";

  // 6. streets: along cell edges. Main roads from the centre out through the gates to the edge of the map.
  const vAdj = new Map<number, Set<number>>();
  const useV = (a: number, b: number) => { (vAdj.get(a) ?? vAdj.set(a, new Set()).get(a)!).add(b); (vAdj.get(b) ?? vAdj.set(b, new Set()).get(b)!).add(a); };
  for (const p of patches) { if (!p.land) continue; for (let k = g.cellStart[p.cell]; k < g.cellStart[p.cell + 1]; k++) { const a = g.cellVerts[k], b = g.cellVerts[k + 1 < g.cellStart[p.cell + 1] ? k + 1 : g.cellStart[p.cell]]; useV(a, b); } }
  const vin = (v: number) => g.vx[v] >= 0 && g.vy[v] >= 0 && g.vx[v] <= W && g.vy[v] <= H;
  const nearestV = (x: number, y: number, ok: (v: number) => boolean = () => true) => { let best = -1, bd = Infinity; for (const v of vAdj.keys()) { if (!ok(v)) continue; const d = (g.vx[v] - x) ** 2 + (g.vy[v] - y) ** 2; if (d < bd) { bd = d; best = v; } } return best; };
  const cost = (a: number, b: number) => { const L = Math.hypot(g.vx[a] - g.vx[b], g.vy[a] - g.vy[b]); const mx = (g.vx[a] + g.vx[b]) / 2, my = (g.vy[a] + g.vy[b]) / 2; return L * (wet(mx, my) ? 6 : 1) * (vin(a) && vin(b) ? 1 : 50); };
  const path = (from: number, to: number): number[] => { // Dijkstra on the edge graph (small graphs: a simple scan is fine)
    const dist = new Map<number, number>([[from, 0]]), prev = new Map<number, number>(), done = new Set<number>();
    for (;;) {
      let u = -1, du = Infinity; for (const [v, d] of dist) if (!done.has(v) && d < du) { du = d; u = v; }
      if (u < 0 || u === to) break; done.add(u);
      for (const w of vAdj.get(u) ?? []) { const nd = du + cost(u, w); if (nd < (dist.get(w) ?? Infinity)) { dist.set(w, nd); prev.set(w, u); } }
    }
    if (!dist.has(to)) return []; const out = [to]; while (out[out.length - 1] !== from) out.push(prev.get(out[out.length - 1])!); return out.reverse();
  };
  const features: Feature[] = []; const filled = new Map<string, Filled>();
  const gen = (type: string, n: number, kind: Feature["kind"], points: number[], attrs: Record<string, string>): Feature =>
    ({ id: `generated.${type}.${n}`, type, label: "", section: "generated", layer: null, kind, points, rank: defaultRank(type, attrs.kind), hidden: false, attrs, line: 0 });
  const cV = nearestV(center[0], center[1]); const mainEdges = new Set<string>(); const ek = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  let roadN = 0;
  const edgeBand = spacingOut * 0.8;
  const exits = [...vAdj.keys()].filter((v) => vin(v) && onLand(g.vx[v], g.vy[v]) && Math.min(g.vx[v], g.vy[v], W - g.vx[v], H - g.vy[v]) < edgeBand);
  const turn = rnd() * 0.5; // drawn either way, so the random sequence stays as it was without roads coming in
  if (cV >= 0) for (let k = 0; k < gates; k++) {
    const a = k < roadIn.length ? roadIn[k] : (k / gates) * Math.PI * 2 + (roadIn.length ? rnd() * 0.5 : k ? rnd() * 0.5 : turn);
    const gx = center[0] + Math.cos(a) * Rw, gy = center[1] + Math.sin(a) * Rw;
    const gV = wallLine.length ? nearestV(gx, gy) : nearestV(gx, gy);
    // out to the edge of the map, on land, roughly the way the gate faces; a gate facing the sea has no road beyond it
    let eV = -1, eBest = Infinity;
    for (const v of exits) { const da = Math.abs(((Math.atan2(g.vy[v] - center[1], g.vx[v] - center[0]) - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (da < 0.9 && da < eBest) { eBest = da; eV = v; } }
    if (gV < 0) continue;
    const route = eV >= 0 ? [...path(cV, gV), ...path(gV, eV).slice(1)] : path(cV, gV); if (route.length < 3) continue;
    const ptsR: number[] = []; for (const v of route) ptsR.push(Math.round(g.vx[v] * 10) / 10, Math.round(g.vy[v] * 10) / 10);
    for (let i = 1; i < route.length; i++) mainEdges.add(ek(route[i - 1], route[i]));
    features.push(gen("road", ++roadN, "line", ptsR, { kind: "road" }));
  }
  // streets: chains of the edges between inner cells, longest first, up to the count asked for
  const streetCount = m.generate.filter((x) => x.type === "road").reduce((a, x) => a + Math.max(0, Math.min(400, Number(x.attrs.count ?? 40))), 0) || 0;
  if (streetCount) {
    const innerEdge = new Set<string>();
    for (const p of patches) { if (!p.inner) continue; for (let k = g.cellStart[p.cell]; k < g.cellStart[p.cell + 1]; k++) { const a = g.cellVerts[k], b = g.cellVerts[k + 1 < g.cellStart[p.cell + 1] ? k + 1 : g.cellStart[p.cell]]; const mx = (g.vx[a] + g.vx[b]) / 2, my = (g.vy[a] + g.vy[b]) / 2; if (!wet(mx, my) && !wet(g.vx[a], g.vy[a]) && !wet(g.vx[b], g.vy[b]) && !mainEdges.has(ek(a, b))) innerEdge.add(ek(a, b)); } }
    const used = new Set<string>(); const chains: number[][] = [];
    for (const e of innerEdge) {
      if (used.has(e)) continue; const [a0, b0] = e.split("-").map(Number); used.add(e); const chain = [a0, b0];
      for (let grow = true; grow && chain.length < 9;) { // keep going as straight as possible
        grow = false; const last = chain[chain.length - 1], prev2 = chain[chain.length - 2];
        let bestN = -1, bestDot = 0.3;
        for (const w of vAdj.get(last) ?? []) { const k2 = ek(last, w); if (used.has(k2) || !innerEdge.has(k2)) continue; const ux = g.vx[last] - g.vx[prev2], uy = g.vy[last] - g.vy[prev2], vx2 = g.vx[w] - g.vx[last], vy2 = g.vy[w] - g.vy[last]; const dot = (ux * vx2 + uy * vy2) / (Math.hypot(ux, uy) * Math.hypot(vx2, vy2) || 1); if (dot > bestDot) { bestDot = dot; bestN = w; } }
        if (bestN >= 0) { used.add(ek(last, bestN)); chain.push(bestN); grow = true; }
      }
      chains.push(chain);
    }
    chains.sort((a, b) => b.length - a.length);
    for (const c of chains.slice(0, streetCount)) { const p: number[] = []; for (const v of c) p.push(Math.round(g.vx[v] * 10) / 10, Math.round(g.vy[v] * 10) / 10); features.push(gen("road", ++roadN, "line", p, { kind: "street" })); }
  }

  // 7. district outlines, and names
  const sound = SOUNDS[hashString(String(m.seed) + m.name) % SOUNDS.length]; const chain = new NameChain(sound.corpus); const nameRnd = randomFor(m.seed, "city-names");
  const used2 = new Set<string>(m.features.map((f) => f.label).filter(Boolean)); const names = new Map<string, { name: string; culture: string }>();
  const name = (kind: string) => { const w = chain.name(nameRnd, used2); return (KIND_NAME[kind] ?? ((x: string) => x))(w); };
  let distN = 0;
  const drawnCut = drawnD.map((f) => [toRing(f.points)]);
  districts.forEach((D, d) => {
    if (D.drawn) return;
    const polys = patches.filter((p) => p.district === d && p.poly.length).map((p) => p.poly);
    if (!polys.length) return;
    let u = polys.length > 1 ? safePc("union", polys[0], ...polys) : polys[0];
    if (drawnCut.length) u = safePc("difference", u, u, drawnCut); // the author's districts stay as drawn
    const ring = largest(u); if (!ring || ring.length < 4) return;
    const pts2 = flat(ring);
    if (D.id) { filled.set(D.id, { kind: "area", points: pts2 }); const f = m.features.find((x) => x.id === D.id)!; if (!f.label) names.set(D.id, { name: name(D.kind), culture: sound.key }); return; }
    const f = gen("district", ++distN, "area", pts2, { kind: D.kind }); features.push(f);
    if (D.kind !== "farmland" || nameRnd() < 0.5) names.set(f.id, { name: name(D.kind), culture: sound.key });
  });
  if (wallLine.length >= 4 && walled) {
    if (wallF) filled.set(wallF.id, { kind: "line", points: wallLine.map((v) => Math.round(v * 10) / 10) });
    else features.push(gen("wall", 1, "line", wallLine.map((v) => Math.round(v * 10) / 10), { gates: String(gates) }));
  }
  void outside;
  const terrain: Terrain = { starts: Int32Array.from([0]), polys: new Float32Array(0), height: new Float32Array(0), spacing: g.spacing };
  return { version: GENERATOR_VERSION, features, filled, names, terrain, timings: { city: performance.now() - t0 } };
}

export type { CellGraph, Random };
