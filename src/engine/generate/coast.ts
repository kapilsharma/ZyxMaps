// Outlines of groups of cells: coastlines and lake shores as closed rings, traced along Voronoi edges.
import type { CellGraph } from "./graph.ts";

/**
 * Closed rings around the cells where mask[i] is set. Each ring follows polygon edges between a masked
 * cell and an unmasked one (or the outside). Rings are smoothed with `smooth` Chaikin passes.
 */
export function maskRings(g: CellGraph, mask: Uint8Array, smooth = 2): number[][] {
  // directed boundary edges, keyed by start vertex: from -> to (cell on the left in walk order)
  const next = new Map<number, number>();
  for (let i = 0; i < g.n; i++) {
    if (!mask[i]) continue;
    const s = g.cellStart[i], e = g.cellStart[i + 1], m = e - s;
    for (let k = 0; k < m; k++) {
      const other = g.cellEdgeNbr[s + k];
      if (other >= 0 && mask[other]) continue;
      next.set(g.cellVerts[s + k], g.cellVerts[s + ((k + 1) % m)]);
    }
  }
  const rings: number[][] = []; const seen = new Set<number>();
  for (const start of [...next.keys()].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const ring: number[] = []; let v = start; let guard = 0;
    while (!seen.has(v) && guard++ < 1e6) {
      seen.add(v); ring.push(clampX(g, g.vx[v]), clampY(g, g.vy[v]));
      const w = next.get(v); if (w === undefined) break; v = w;
    }
    if (ring.length >= 6) rings.push(chaikin(ring, smooth));
  }
  return rings;
}

const clampX = (g: CellGraph, x: number) => Math.max(0, Math.min(g.width, x));
const clampY = (g: CellGraph, y: number) => Math.max(0, Math.min(g.height, y));

export function chaikin(p: number[], passes: number): number[] {
  let cur = p;
  for (let t = 0; t < passes; t++) {
    const out: number[] = []; const n = cur.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const x0 = cur[i * 2], y0 = cur[i * 2 + 1], x1 = cur[j * 2], y1 = cur[j * 2 + 1];
      out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    cur = out;
  }
  return cur;
}

/** Connected groups of cells where mask[i] is set; returns a component id per cell (-1 outside) and the count. */
export function components(g: CellGraph, mask: Uint8Array): { id: Int32Array; count: number } {
  const id = new Int32Array(g.n).fill(-1); let count = 0;
  for (let i = 0; i < g.n; i++) {
    if (!mask[i] || id[i] >= 0) continue;
    const stack = [i]; id[i] = count;
    while (stack.length) { const c = stack.pop()!; for (let k = g.nbrStart[c]; k < g.nbrStart[c + 1]; k++) { const q = g.nbr[k]; if (mask[q] && id[q] < 0) { id[q] = count; stack.push(q); } } }
    count++;
  }
  return { id, count };
}
