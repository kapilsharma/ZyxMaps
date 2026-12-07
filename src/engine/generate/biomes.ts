// Biomes (ADR 0005): from temperature and moisture, Whittaker style, with height and water exceptions.
// Our own table; the idea of a temperature × moisture matrix follows Azgaar's generator. Engine code.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";
import type { Climate } from "./climate.ts";
import type { Water } from "./rivers.ts";

export interface BiomeInfo { id: number; key: string; name: string; color: string; forest: boolean; }

export const BIOMES: BiomeInfo[] = [
  { id: 0, key: "water", name: "Water", color: "#a9c7d9", forest: false },
  { id: 1, key: "glacier", name: "Glacier", color: "#eef1f2", forest: false },
  { id: 2, key: "tundra", name: "Tundra", color: "#cfd2bf", forest: false },
  { id: 3, key: "cold-steppe", name: "Cold steppe", color: "#d8d4b0", forest: false },
  { id: 4, key: "taiga", name: "Taiga", color: "#a9bb95", forest: true },
  { id: 5, key: "desert", name: "Desert", color: "#ecdcaa", forest: false },
  { id: 6, key: "grassland", name: "Grassland", color: "#d9dba4", forest: false },
  { id: 7, key: "temperate-forest", name: "Temperate forest", color: "#b5c796", forest: true },
  { id: 8, key: "temperate-rainforest", name: "Temperate rainforest", color: "#9fbb8c", forest: true },
  { id: 9, key: "hot-desert", name: "Hot desert", color: "#f0d9a0", forest: false },
  { id: 10, key: "savanna", name: "Savanna", color: "#e2d89c", forest: false },
  { id: 11, key: "tropical-forest", name: "Tropical seasonal forest", color: "#b3c88a", forest: true },
  { id: 12, key: "rainforest", name: "Tropical rainforest", color: "#94b580", forest: true },
  { id: 13, key: "wetland", name: "Wetland", color: "#b9c9a8", forest: false },
  { id: 14, key: "alpine", name: "Alpine", color: "#d2c7b4", forest: false },
];
export const BIOME = Object.fromEntries(BIOMES.map((b) => [b.key, b.id])) as Record<string, number>;

/** Biome for a land cell from its temperature (°C), moisture (rain units, ~1 is normal) and height. */
export function biomeFor(temp: number, moist: number, h: number): number {
  if (temp < -10) return BIOME.glacier;
  if (h > 72 && temp < 6) return BIOME.alpine;
  if (temp < 0) return BIOME.tundra;
  const band = moist < 0.12 ? 0 : moist < 0.35 ? 1 : moist < 0.9 ? 2 : 3; // dry, semi-dry, moist, wet
  if (temp < 8) return [BIOME["cold-steppe"], BIOME.taiga, BIOME.taiga, BIOME.taiga][band];
  if (temp < 19) return [BIOME.desert, BIOME.grassland, BIOME["temperate-forest"], BIOME["temperate-rainforest"]][band];
  return [BIOME["hot-desert"], BIOME.savanna, BIOME["tropical-forest"], BIOME.rainforest][band];
}

/** Forest kinds in the file mapped to biomes, for hand-drawn forests. */
export const FOREST_KIND: Record<string, number> = { conifer: BIOME.taiga, broadleaf: BIOME["temperate-forest"], mixed: BIOME["temperate-forest"], jungle: BIOME.rainforest, dead: BIOME.tundra };
export function forestKindOf(biome: number): string {
  if (biome === BIOME.taiga) return "conifer";
  if (biome === BIOME.rainforest || biome === BIOME["tropical-forest"]) return "jungle";
  return "broadleaf";
}

export interface Biomes { biome: Uint8Array; moisture: Float32Array; }

export function biomes(g: CellGraph, h: Float32Array, cl: Climate, w: Water): Biomes {
  const n = g.n; const biome = new Uint8Array(n); const moisture = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (h[i] < SEA_LEVEL) { biome[i] = BIOME.water; continue; }
    // rain, plus water from rivers and lakes nearby
    let m = cl.prec[i] + Math.min(0.6, 0.25 * Math.log10(1 + w.flux[i] / w.threshold));
    let nearLake = false;
    for (const q of neighbours(g, i)) { if (w.lake[q]) { m += 0.25; nearLake = true; } m += 0.15 * cl.prec[q] / 6; }
    moisture[i] = m;
    biome[i] = w.lake[i] ? BIOME.water : nearLake && h[i] < SEA_LEVEL + 8 && m > 0.6 && cl.temp[i] > 0 ? BIOME.wetland : biomeFor(cl.temp[i], m, h[i]);
  }
  // smooth single-cell speckles: a cell unlike all its land neighbours takes their most common biome
  const out = biome.slice();
  for (let i = 0; i < n; i++) {
    if (biome[i] === BIOME.water) continue;
    const count = new Map<number, number>(); let same = 0, land = 0;
    for (const q of neighbours(g, i)) { if (biome[q] === BIOME.water) continue; land++; if (biome[q] === biome[i]) same++; count.set(biome[q], (count.get(biome[q]) ?? 0) + 1); }
    if (land >= 3 && same === 0) { let best = biome[i], bc = 0; for (const [b, c] of count) if (c > bc) { bc = c; best = b; } out[i] = best; }
  }
  return { biome: out, moisture };
}
