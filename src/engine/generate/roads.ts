// Roads (G2): least-cost paths over land. Slopes, river crossings, forests, wetland and ice cost more;
// cells that already carry a road are cheap, so roads merge into networks. Engine code.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import { BIOME } from "./biomes.ts";

export function travelCost(g: CellGraph, h: Float32Array, biome: Uint8Array, river: Uint8Array, lake: Uint8Array): Float32Array {
  const c = new Float32Array(g.n);
  for (let i = 0; i < g.n; i++) {
    if (h[i] < SEA_LEVEL || lake[i]) { c[i] = Infinity; continue; }
    let v = 1 + Math.max(0, h[i] - 40) * 0.06;
    const b = biome[i];
    if (b === BIOME.glacier) v += 6; else if (b === BIOME.wetland) v += 2; else if (b === BIOME.rainforest || b === BIOME["temperate-rainforest"]) v += 1.2;
    else if (b === BIOME.taiga || b === BIOME["temperate-forest"] || b === BIOME["tropical-forest"]) v += 0.6; else if (b === BIOME.alpine) v += 2;
    if (river[i]) v += 1.5; // a bridge or ford
    c[i] = v;
  }
  return c;
}

/**
 * Cheapest path from `from` to the nearest cell where `isTarget` is true (Dijkstra with a binary heap).
 * `roadCells` make travel cheap (existing roads). Returns cells from `from` to the target, or [].
 */
export function cheapestPath(g: CellGraph, cost: Float32Array, roadCells: Uint8Array, from: number, isTarget: (i: number) => boolean, maxCost = Infinity): number[] {
  const dist = new Map<number, number>(); const prev = new Map<number, number>();
  const heap: [number, number][] = [[0, from]]; dist.set(from, 0);
  const push = (v: number, c: number) => { heap.push([v, c]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= v) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, c] = pop();
    if (d > (dist.get(c) ?? Infinity)) continue;
    if (c !== from && isTarget(c)) { const path = [c]; let p = c; while (prev.has(p)) { p = prev.get(p)!; path.unshift(p); } return path; }
    if (d > maxCost) break;
    for (const q of neighbours(g, c)) {
      if (!Number.isFinite(cost[q])) continue;
      const step = (roadCells[q] ? 0.35 : 1) * (cost[c] + cost[q]) / 2;
      const nd = d + step;
      if (nd < (dist.get(q) ?? Infinity)) { dist.set(q, nd); prev.set(q, c); push(nd, q); }
    }
  }
  return [];
}
