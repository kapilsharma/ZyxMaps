// Settlements (G2, G7): a suitability score per land cell (fertile biome, fresh water, coast, gentle
// ground); named settlements are placed first at their hints, then the rest by score with spacing.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import type { Water } from "./rivers.ts";
import { BIOME } from "./biomes.ts";
import type { Random } from "./random.ts";

/** How good a biome is to live in, 0-1. */
const FERTILITY: Record<number, number> = {
  [BIOME.glacier]: 0, [BIOME.tundra]: 0.15, [BIOME["cold-steppe"]]: 0.3, [BIOME.taiga]: 0.35, [BIOME.desert]: 0.15,
  [BIOME.grassland]: 0.9, [BIOME["temperate-forest"]]: 0.75, [BIOME["temperate-rainforest"]]: 0.6, [BIOME["hot-desert"]]: 0.1,
  [BIOME.savanna]: 0.6, [BIOME["tropical-forest"]]: 0.55, [BIOME.rainforest]: 0.4, [BIOME.wetland]: 0.35, [BIOME.alpine]: 0.1,
};

export interface Site {
  coast: Uint8Array;      // next to the sea
  lakeShore: Uint8Array;  // next to a lake
  river: Uint8Array;      // carries a river
  mouth: Uint8Array;      // river cell next to the sea
  score: Float32Array;
}

export function siteData(g: CellGraph, h: Float32Array, biome: Uint8Array, w: Water, riverCells: Uint8Array): Site {
  const n = g.n;
  const coast = new Uint8Array(n), lakeShore = new Uint8Array(n), mouth = new Uint8Array(n), score = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (h[i] < SEA_LEVEL || w.lake[i]) continue;
    let steep = 0;
    for (const q of neighbours(g, i)) {
      if (h[q] < SEA_LEVEL) coast[i] = 1; else if (w.lake[q]) lakeShore[i] = 1;
      steep = Math.max(steep, Math.abs(h[q] - h[i]));
    }
    if (riverCells[i] && coast[i]) mouth[i] = 1;
    let s = (FERTILITY[biome[i]] ?? 0.3) * 2;
    s += Math.min(1.5, 0.5 * Math.log10(1 + w.flux[i] / w.threshold) * 2); // fresh water
    if (riverCells[i]) s += 0.6;
    if (coast[i]) s += 0.5;
    if (lakeShore[i]) s += 0.5;
    if (mouth[i]) s += 1.0; // river mouths make harbours and markets
    s -= Math.max(0, h[i] - 45) * 0.04 + steep * 0.05;
    score[i] = Math.max(0.02, s); // never zero on land: a hint (place=, on=) must be able to win over a poor score
  }
  return { coast, lakeShore, river: riverCells, mouth, score };
}

/** Minimum distance between settlements, in cells, by kind. */
export const SPACING: Record<string, number> = { capital: 9, city: 6, port: 5, town: 4, fort: 4, village: 2.5, hamlet: 2 };

export interface Placed { cell: number; kind: string; id: string | null; }

/**
 * Pick the best cell that passes `ok` and keeps its distance from `taken`. Scores are varied a little
 * by `rnd` so equal places do not always win in the same order.
 */
export function pickCell(g: CellGraph, site: Site, taken: Placed[], kind: string, ok: (i: number) => boolean, rnd: Random): number {
  const min = (SPACING[kind] ?? 3) * g.spacing; let best = -1, bs = 0;
  for (let i = 0; i < g.n; i++) {
    if (site.score[i] <= 0 || !ok(i)) continue;
    const s = site.score[i] * (0.85 + 0.3 * rnd());
    if (s <= bs) continue;
    let far = true;
    for (const t of taken) { const need = Math.max(min, (SPACING[t.kind] ?? 3) * g.spacing) * 0.75; if ((g.x[i] - g.x[t.cell]) ** 2 + (g.y[i] - g.y[t.cell]) ** 2 < need * need) { far = false; break; } }
    if (far) { bs = s; best = i; }
  }
  return best;
}
