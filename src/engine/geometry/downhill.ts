// "Flow downhill" for the river tool (D2): a height grid built from the generated terrain, with
// depressions filled (priority flood) so that every land cell drains, and the path water takes from a
// point to the sea. Engine code: no Obsidian, no DOM; works from the model's Terrain alone.
import type { Terrain } from "../model/map.ts";

const SEA = 20;

export interface HeightGrid { cols: number; rows: number; cell: number; h: Float32Array; filled: Float32Array; down: Int32Array; }

/** Build a grid (about `cols` columns) from terrain cells: each grid cell takes the nearest land cell's height, or sea. */
export function heightGrid(t: Terrain, width: number, height: number, cols = 256): HeightGrid {
  const cell = width / cols; const rows = Math.max(1, Math.round(height / cell));
  const h = new Float32Array(cols * rows); // 0 = sea
  // land cell centres, bucketed by grid cell for a nearest-centre lookup
  const n = t.height.length; const cx = new Float32Array(n), cy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0; const a = t.starts[i], b = t.starts[i + 1];
    for (let k = a; k < b; k += 2) { sx += t.polys[k]; sy += t.polys[k + 1]; }
    const m = (b - a) / 2; cx[i] = sx / m; cy[i] = sy / m;
  }
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const k = Math.floor(cy[i] / cell) * cols + Math.floor(cx[i] / cell); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(i); }
  const reach = Math.ceil(t.spacing / cell) + 1; const maxD = t.spacing * 0.75;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * cell, y = (r + 0.5) * cell; let best = -1, bd = maxD * maxD;
    for (let dr = -reach; dr <= reach; dr++) for (let dc = -reach; dc <= reach; dc++) {
      const list = buckets.get((r + dr) * cols + (c + dc)); if (!list) continue;
      for (const i of list) { const d = (cx[i] - x) ** 2 + (cy[i] - y) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    h[r * cols + c] = best >= 0 ? t.height[best] : 0;
  }
  // priority flood from the sea (and the map edge): filled heights and the downhill neighbour of each cell
  const filled = new Float32Array(h.length), down = new Int32Array(h.length).fill(-1), done = new Uint8Array(h.length);
  const heap: [number, number][] = [];
  const push = (v: number, i: number) => { heap.push([v, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= v) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < h.length; i++) { const r = Math.floor(i / cols), c = i % cols; if (h[i] < SEA || r === 0 || c === 0 || r === rows - 1 || c === cols - 1) { filled[i] = h[i]; done[i] = 1; push(h[i], i); } }
  while (heap.length) {
    const [, i] = pop(); const r = Math.floor(i / cols), c = i % cols;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue; const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
      const q = rr * cols + cc; if (done[q]) continue;
      done[q] = 1; filled[q] = Math.max(h[q], filled[i] + 1e-3); down[q] = i; push(filled[q], q);
    }
  }
  return { cols, rows, cell, h, filled, down };
}

/** The way water runs from (x, y) to the sea, as a flat x,y list (empty if (x, y) is not on land). */
export function downhillPath(g: HeightGrid, x: number, y: number): number[] {
  let i = Math.floor(y / g.cell) * g.cols + Math.floor(x / g.cell);
  if (i < 0 || i >= g.h.length || g.h[i] < SEA) return [];
  const out = [x, y]; const seen = new Set<number>();
  while (i >= 0 && !seen.has(i)) {
    seen.add(i);
    const r = Math.floor(i / g.cols), c = i % g.cols;
    out.push((c + 0.5) * g.cell, (r + 0.5) * g.cell);
    if (g.h[i] < SEA) break; // reached the sea: the last point is just offshore
    i = g.down[i];
  }
  return out;
}
