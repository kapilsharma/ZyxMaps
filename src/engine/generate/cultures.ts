// Cultures (G6): a few culture regions spread over the land from seed cells. Crossing water, steep
// ground and a change of biome cost more, so cultures follow landmasses and terrain. Each culture's
// sound fits its homeland: cold land is Northern, hot dry land Desert, small hot islands Isles, and so on.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import type { Climate } from "./climate.ts";
import { BIOME } from "./biomes.ts";
import { components } from "./coast.ts";
import { SOUNDS } from "./names.ts";
import type { Random } from "./random.ts";

export interface Culture {
  id: number; sound: string; centre: number;
  /** Random worlds (issue #5): the culture's name and the id of the name base it speaks in (world/names.ts). */
  name?: string; base?: string;
}
export interface Cultures { list: Culture[]; /** Culture id per cell, -1 for water. */ of: Int16Array; }

/** Which sound suits a homeland: from its temperature, moisture and biome. */
export function soundFor(temp: number, prec: number, biome: number, islandCells: number): string {
  if (temp < 4 || biome === BIOME.tundra || biome === BIOME.taiga || biome === BIOME.glacier) return "northern";
  if (temp > 19 && prec < 0.35) return "desert";
  if (temp > 17 && islandCells < 200) return "isles";
  if (prec < 0.35) return "steppe";
  if (biome === BIOME["temperate-forest"] || biome === BIOME["temperate-rainforest"]) return "sylvan";
  return "aurelic";
}

export function cultures(g: CellGraph, h: Float32Array, cl: Climate, biome: Uint8Array, rnd: Random, count?: number): Cultures {
  const n = g.n; const of = new Int16Array(n).fill(-1);
  const land = Uint8Array.from(h, (v) => (v >= SEA_LEVEL ? 1 : 0));
  const lc = components(g, land);
  const size = new Int32Array(lc.count); for (let i = 0; i < n; i++) if (lc.id[i] >= 0) size[lc.id[i]]++;
  const totalLand = size.reduce((a, b) => a + b, 0);
  // number of cultures: about one per 400 land cells, at least 2, at most 8 (or as asked)
  const k = Math.max(1, Math.min(8, count ?? Math.max(2, Math.round(totalLand / 400))));
  // seeds: spread out over the land, favouring big landmasses (pick far from earlier seeds)
  const landCells: number[] = []; for (let i = 0; i < n; i++) if (land[i] && size[lc.id[i]] >= 8) landCells.push(i);
  if (!landCells.length) return { list: [], of };
  const list: Culture[] = [];
  const centres: number[] = [];
  for (let c = 0; c < k; c++) {
    let best = -1, bestScore = -Infinity;
    for (let t = 0; t < 40; t++) {
      const i = landCells[Math.floor(rnd() * landCells.length)];
      let d = Infinity; for (const o of centres) d = Math.min(d, Math.hypot(g.x[i] - g.x[o], g.y[i] - g.y[o]));
      const fresh = !centres.some((o) => lc.id[o] === lc.id[i]); // a landmass with no culture yet
      const score = (centres.length ? d : 0) + Math.log(size[lc.id[i]]) * g.spacing * 3 + (fresh ? g.spacing * 12 : 0) + rnd() * g.spacing;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    centres.push(best);
  }
  const usedSounds = new Map<string, number>();
  centres.forEach((cell, id) => {
    let sound = soundFor(cl.temp[cell], cl.prec[cell], biome[cell], size[lc.id[cell]]);
    // keep neighbouring cultures audibly different when two homelands would sound the same
    if ((usedSounds.get(sound) ?? 0) >= 1) { const free = SOUNDS.map((s) => s.key).filter((s) => !usedSounds.has(s)); if (free.length) sound = free[Math.floor(rnd() * free.length)]; }
    usedSounds.set(sound, (usedSounds.get(sound) ?? 0) + 1);
    list.push({ id, sound, centre: cell });
  });
  // expansion: cheapest first (Dijkstra over cells)
  const cost = new Float64Array(n).fill(Infinity);
  const heap: [number, number][] = [];
  const push = (c: number, v: number) => { heap.push([v, c]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= v) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  list.forEach((c) => { cost[c.centre] = 0; of[c.centre] = c.id; push(c.centre, 0); });
  while (heap.length) {
    const [v, c] = pop(); if (v > cost[c]) continue;
    for (const q of neighbours(g, c)) {
      let step = 1;
      if (!land[q]) step = 25; // crossing water
      else { step += Math.abs(h[q] - h[c]) * 0.15; if (biome[q] !== biome[c]) step += 1.5; if (h[q] > 65) step += 3; }
      const nv = v + step;
      if (nv < cost[q]) { cost[q] = nv; of[q] = of[c]; push(q, nv); }
    }
  }
  for (let i = 0; i < n; i++) if (!land[i]) of[i] = -1;
  return { list, of };
}
