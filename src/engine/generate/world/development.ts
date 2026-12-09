// Adapted from Azgaar's Fantasy Map Generator: src/model/society/development-generator.ts (`generate`, `smooth`,
// `ofCulture`, `getNoise`, `hashString`) and the constants of src/data/development.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). How developed the people of each land cell are, 1 (foragers) to 100: their culture's
// level and way of life, the land's biome, rivers and harbours, smoothed and stirred by a little noise. States use it
// for tribal forms. Changes (ADR 0009, issue #7): `pack` and `options` come from the World passed in. Left out:
// eras, averages and the editing API.
import type { Culture, World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";

const SMOOTHING = 2; // passes averaging each land cell with its neighbors, before the noise
const NOISE = 9; // the waves' amplitude, in points
const WAVES = 3; // waves across the map
const RIVER = 1;
const COAST = 1;
const MIN_BURG = 5; // a generated town is past the foragers' era, whatever its land

const DEFAULT_DEVELOPMENT = 33; // a culture's level when none is set: Commercial Revolution
const WILDLANDS_DEVELOPMENT = 3; // foragers

/** How a way of life adds to its culture's development */
const CULTURE_TYPE_DEVELOPMENT: Record<string, number> = { Generic: 0, River: 2, Naval: 3, Lake: 1, Highland: -2, Nomadic: -3, Hunting: -4 };

class DevelopmentGenerator {
  /** Make development from the cultures and land */
  generate(w: World): void {
    const { cells, cultures } = w.pack;
    const biomes = getDefaultBiomes();
    const n = cells.i.length;
    const levels = cultures.map((culture) => (culture ? this.ofCulture(culture) : 0));
    const noise = this.getNoise(w);

    const field = new Float32Array(n);
    for (let cell = 0; cell < n; cell++) {
      if (cells.h[cell] < 20) continue;
      const biome = biomes[cells.biome[cell]]?.development ?? 0;
      const water = (cells.r[cell] ? RIVER : 0) + (cells.harbor[cell] ? COAST : 0);
      field[cell] = (levels[cells.culture[cell]] ?? levels[0]) + biome + water;
    }
    const smooth = this.smooth(w, field);

    const development = new Uint8Array(n);
    for (let cell = 0; cell < n; cell++) {
      if (cells.h[cell] < 20 || (!cells.pop[cell] && !cells.burg[cell])) continue; // no people, no development
      const least = cells.burg[cell] ? MIN_BURG : 1;
      development[cell] = Math.max(least, Math.min(100, Math.round(smooth[cell] + noise(cell))));
    }
    cells.development = development;
  }

  private smooth(w: World, field: Float32Array): Float32Array {
    const { cells } = w.pack;
    let current = field;
    for (let pass = 0; pass < SMOOTHING; pass++) {
      const next = new Float32Array(current.length);
      for (let cell = 0; cell < current.length; cell++) {
        if (cells.h[cell] < 20) continue;
        let sum = current[cell];
        let count = 1;
        for (const neighbor of cells.c[cell]) {
          if (cells.h[neighbor] < 20) continue;
          sum += current[neighbor];
          count++;
        }
        next[cell] = sum / count;
      }
      current = next;
    }
    return current;
  }

  /** A culture's development at its center: its own level and its way of life */
  ofCulture(culture: Culture): number {
    if (!culture.i) return WILDLANDS_DEVELOPMENT;
    return (culture.development ?? DEFAULT_DEVELOPMENT) + (CULTURE_TYPE_DEVELOPMENT[culture.type] ?? 0);
  }

  /** Value noise in two octaves, the same for the same seed */
  private getNoise(w: World): (cell: number) => number {
    const points = w.pack.cells.p;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (point[0] < minX) minX = point[0];
      if (point[0] > maxX) maxX = point[0];
      if (point[1] < minY) minY = point[1];
      if (point[1] > maxY) maxY = point[1];
    }
    const size = Math.max(maxX - minX, maxY - minY);
    const seed = hashString(String(w.options.seed));
    const lattice = (x: number, y: number) => {
      let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
    };
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const valueNoise = (x: number, y: number) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = smooth(x - ix);
      const fy = smooth(y - iy);
      const top = lattice(ix, iy) + (lattice(ix + 1, iy) - lattice(ix, iy)) * fx;
      const bottom = lattice(ix, iy + 1) + (lattice(ix + 1, iy + 1) - lattice(ix, iy + 1)) * fx;
      return top + (bottom - top) * fy;
    };
    return (cell) => {
      const x = ((points[cell][0] - minX) / (size || 1)) * WAVES;
      const y = ((points[cell][1] - minY) / (size || 1)) * WAVES;
      return NOISE * (0.67 * valueNoise(x, y) + 0.33 * valueNoise(x * 2 + 17, y * 2 + 17));
    };
  }
}

/** FNV-1a: a seed's text as a 32-bit number */
function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export const Development = new DevelopmentGenerator();
