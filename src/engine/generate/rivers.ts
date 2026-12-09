// Rivers and lakes (ADR 0005). Depressions are filled (priority flood) so every land cell drains to
// water; deep enough depressions become lakes. Water flows to the lowest neighbour and accumulates;
// cells with enough flow carry rivers, traced from their sources to the sea, a lake or a larger river.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import { chaikinOpen } from "../geometry/line.ts";

export interface River {
  /** Cells from source to mouth. */
  cells: number[];
  /** Flat x,y list, smoothed. */
  points: number[];
  /** Width factor per point (1 = a normal river); with `mapWidths`, full widths in map units. */
  widths: number[];
  /** A random world's rivers (issue #9): `widths` are in map units, so a river grows as the map is zoomed in. */
  mapWidths?: boolean;
  /** Flow at the mouth, in multiples of the river threshold. */
  flow: number;
  /** Where it ends. */
  mouth: "sea" | "lake" | "river";
  /** A name the generator gave it (random worlds: Azgaar's river names, issue #5). */
  name?: string;
}

export interface Water {
  /** Height with depressions filled: every land cell drains. */
  filled: Float32Array;
  /** Cell that each land cell drains to (-1 for water). */
  down: Int32Array;
  flux: Float32Array;
  /** Cells that are part of a generated lake. */
  lake: Uint8Array;
  rivers: River[];
  threshold: number;
}

/** Minimal binary heap of cells keyed by a value (lowest first). */
class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(cell: number, value: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(cell); v.push(value);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= value) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = cell; v[i] = value;
  }
  pop(): number {
    const k = this.k, v = this.v; const top = k[0]; const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; let mv = lv; if (l < n && v[l] < mv) { m = l; mv = v[l]; } if (r < n && v[r] < mv) { m = r; mv = v[r]; } if (m === i) break; k[i] = k[m]; v[i] = v[m]; i = m; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export interface RiverOptions {
  /** Cells on hand-drawn rivers: generated rivers end where they reach one, and never start on one. */
  drawnRiver?: Uint8Array;
  /** Keep at most this many generated river systems (largest first). */
  maxRivers?: number;
}

export function water(g: CellGraph, h: Float32Array, prec: Float32Array, opts: RiverOptions = {}): Water {
  const n = g.n; const eps = 1e-3;
  const isWater = (i: number) => h[i] < SEA_LEVEL;
  // 1. priority flood from every water cell
  const filled = new Float32Array(n); const done = new Uint8Array(n); const heap = new Heap();
  for (let i = 0; i < n; i++) if (isWater(i)) { filled[i] = h[i]; done[i] = 1; heap.push(i, h[i]); }
  if (!heap.size) { // no water at all: drain to the lowest border cell
    let low = 0; for (let i = 0; i < n; i++) if (g.border[i] && h[i] < h[low]) low = i;
    filled[low] = h[low]; done[low] = 1; heap.push(low, h[low]);
  }
  const down = new Int32Array(n).fill(-1);
  const orderUp: number[] = []; // land cells from low to high (by filled height)
  while (heap.size) {
    const c = heap.pop();
    for (const q of neighbours(g, c)) {
      if (done[q]) continue;
      done[q] = 1; filled[q] = Math.max(h[q], filled[c] + eps); down[q] = c;
      orderUp.push(q); heap.push(q, filled[q]);
    }
  }
  // 2. lakes: depressions at least 1.5 deep and 3 cells big
  const lake = new Uint8Array(n);
  const deep = new Uint8Array(n); for (let i = 0; i < n; i++) if (!isWater(i) && filled[i] - h[i] > 1.5) deep[i] = 1;
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!deep[i] || seen[i]) continue;
    const comp: number[] = []; const stack = [i]; seen[i] = 1;
    while (stack.length) { const c = stack.pop()!; comp.push(c); for (const q of neighbours(g, c)) if (deep[q] && !seen[q]) { seen[q] = 1; stack.push(q); } }
    if (comp.length >= 3) for (const c of comp) lake[c] = 1;
  }
  // 3. flow accumulation, from high to low
  const flux = new Float32Array(n);
  for (let i = 0; i < n; i++) if (!isWater(i)) flux[i] = prec[i];
  for (let k = orderUp.length - 1; k >= 0; k--) { const c = orderUp[k]; const d = down[c]; if (d >= 0 && !isWater(d)) flux[d] += flux[c]; }
  // threshold: a river needs the rain of about 7 average land cells
  let landPrec = 0, landN = 0; for (let i = 0; i < n; i++) if (!isWater(i)) { landPrec += prec[i]; landN++; }
  const threshold = Math.max(1e-6, (landPrec / Math.max(1, landN)) * 7);
  // 4. trace rivers from their sources (highest first, so main stems are traced before tributaries)
  const drawn = opts.drawnRiver;
  const isRiverCell = (i: number) => !isWater(i) && !lake[i] && flux[i] >= threshold && !(drawn && drawn[i]);
  const hasRiverUpstream = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (isRiverCell(i) && down[i] >= 0) hasRiverUpstream[down[i]] = 1;
  const sources: number[] = [];
  for (let i = 0; i < n; i++) if (isRiverCell(i) && !hasRiverUpstream[i]) sources.push(i);
  sources.sort((a, b) => filled[b] - filled[a] || a - b);
  const onRiver = new Uint8Array(n);
  let rivers: River[] = [];
  for (const s of sources) {
    const cells: number[] = []; let c = s; let mouth: River["mouth"] = "sea";
    for (;;) {
      cells.push(c); onRiver[c] = 1;
      const d = down[c];
      if (d < 0) { mouth = "sea"; break; }
      if (isWater(d)) { cells.push(d); mouth = "sea"; break; }
      if (lake[d]) { cells.push(d); mouth = "lake"; break; }
      if (drawn && drawn[d]) { cells.push(d); mouth = "river"; break; }
      if (onRiver[d]) { cells.push(d); mouth = "river"; break; }
      c = d;
    }
    if (cells.length < 3) continue;
    const pts: number[] = []; const w: number[] = [];
    for (let k = 0; k < cells.length; k++) {
      const ci = cells[k];
      if (k === cells.length - 1 && mouth !== "river") { // end at the shore: halfway into the water cell
        const p = cells[k - 1]; pts.push((g.x[p] + g.x[ci]) / 2, (g.y[p] + g.y[ci]) / 2); w.push(w[w.length - 1]);
      } else { pts.push(g.x[ci], g.y[ci]); w.push(widthFor(flux[k === cells.length - 1 ? cells[k - 1] : ci] / threshold)); }
    }
    const sm = chaikinOpen(pts, 2);
    rivers.push({ cells, points: sm.points, widths: resample(w, sm.points.length / 2), flow: flux[cells[cells.length - 2]] / threshold, mouth });
  }
  if (opts.maxRivers !== undefined && rivers.length > opts.maxRivers) {
    // keep the largest systems: rivers that reach the sea or a lake, by flow, plus their tributaries' order
    rivers = [...rivers].sort((a, b) => b.flow - a.flow).slice(0, opts.maxRivers);
  }
  return { filled, down, flux, lake, rivers, threshold };
}

/** River width factor from flow (in multiples of the threshold): 0.5 at a source, about 3 for the largest. */
export const widthFor = (f: number) => Math.min(3, 0.45 + 0.75 * Math.log10(1 + f));

function resample(w: number[], n: number): number[] {
  if (w.length === n) return w;
  return Array.from({ length: n }, (_, i) => { const t = (i / Math.max(1, n - 1)) * (w.length - 1); const a = Math.floor(t), b = Math.min(w.length - 1, a + 1); return w[a] + (w[b] - w[a]) * (t - a); });
}
