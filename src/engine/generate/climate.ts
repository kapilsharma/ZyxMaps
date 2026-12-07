// Climate (ADR 0005): temperature from latitude and height; precipitation carried by prevailing winds,
// picked up over sea, dropped on rising land, with rain shadows behind ranges. Engine code.
import type { CellGraph } from "./graph.ts";
import { neighbours } from "./graph.ts";
import { SEA_LEVEL } from "./heightmap.ts";

export interface Climate {
  /** Latitude of each cell, degrees (north positive). */
  lat: Float32Array;
  /** Mean temperature, °C. */
  temp: Float32Array;
  /** Precipitation, relative units (about 0-3; 1 is "normal"). */
  prec: Float32Array;
}

/** World maps span 75° N (top) to 75° S (bottom) until a frontmatter key says otherwise. */
export const LAT_TOP = 75, LAT_BOTTOM = -75;

/** Height (0-100) to metres above sea level. */
export const metres = (h: number) => (h <= SEA_LEVEL ? 0 : ((h - SEA_LEVEL) / (100 - SEA_LEVEL)) * 6000);

export function climate(g: CellGraph, h: Float32Array, latTop = LAT_TOP, latBottom = LAT_BOTTOM): Climate {
  const n = g.n;
  const lat = new Float32Array(n), temp = new Float32Array(n), prec = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lat[i] = latTop + ((latBottom - latTop) * g.y[i]) / g.height;
    const a = Math.abs(lat[i]);
    temp[i] = 28 - 52 * (a / 90) ** 2 - 6.5 * (metres(h[i]) / 1000); // 28 °C at the equator, about 12 °C at 50°, -8 °C at 75°; -6.5 °C per km up
  }
  // Prevailing winds by latitude band: easterly trade winds (0-30°), westerlies (30-60°), polar easterlies.
  const fromWest = (la: number) => { const a = Math.abs(la); return a >= 30 && a < 60; };
  // Moisture is carried cell to cell downwind: process cells in wind order.
  const order = Array.from({ length: n }, (_, i) => i);
  const moist = new Float32Array(n);
  const pass = (west: boolean) => {
    const cells = order.filter((i) => fromWest(lat[i]) === west).sort((a, b) => (west ? g.x[a] - g.x[b] : g.x[b] - g.x[a]));
    for (const c of cells) {
      let sum = 0, k = 0, hUp = 0;
      for (const q of neighbours(g, c)) {
        const upwind = west ? g.x[q] < g.x[c] - g.spacing * 0.2 : g.x[q] > g.x[c] + g.spacing * 0.2;
        if (upwind && fromWest(lat[q]) === west) { sum += moist[q]; hUp += Math.max(h[q], SEA_LEVEL); k++; }
      }
      const incoming = k ? sum / k : 1; // the map edge: air arrives from the ocean, fully moist
      if (h[c] < SEA_LEVEL) {
        // evaporation over sea, more in the warm
        moist[c] = Math.min(1.2, incoming + 0.08 + 0.004 * Math.max(0, temp[c]));
        prec[c] = incoming * 0.05;
      } else {
        const rise = k ? Math.max(0, h[c] - hUp / k) : 0; // air forced up a slope drops more rain
        const p = incoming * (0.07 + 0.03 * rise);
        prec[c] = p; moist[c] = Math.max(0, incoming - p * 0.9);
      }
    }
  };
  pass(true); pass(false);
  // Latitude belts: wet near the equator, dry near 30° (subtropical highs), wetter again in the mid-latitudes.
  for (let i = 0; i < n; i++) {
    const a = Math.abs(lat[i]);
    const belt = 0.65 + 0.6 * Math.exp(-((a / 10) ** 2)) - 0.35 * Math.exp(-(((a - 28) / 8) ** 2)) + 0.25 * Math.exp(-(((a - 50) / 10) ** 2));
    prec[i] = Math.max(0, prec[i] * belt * 12); // scale to about 1 for a normal wet land cell
  }
  return { lat, temp, prec };
}
