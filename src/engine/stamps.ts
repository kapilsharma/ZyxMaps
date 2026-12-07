// Stamps (D3, D8): map symbols such as mountains, hills and trees, placed one by one or scattered with
// a brush. A `stamp` feature is a group of one symbol at many points:
//   peaks is stamp(symbol=mountain, size=24):
//     1200,400 1230,410 1262,398
// Built-in symbols are drawn from the shapes below, by the PixiJS renderer and the SVG export alike.
// A custom symbol comes from a stamp set: `stamp(set=desert, symbol=dune)` is the SVG file
// `stamps/desert/dune.svg` in the project folder. Engine code: no Obsidian, no DOM.
import type { Feature, MapModel } from "./model/map.ts";
import { randomFor } from "./generate/random.ts";

/** One shape of a symbol, in a unit box: x from -0.5 to 0.5, y from -1 (top) to 0 (the base, where the point is). */
export interface SymbolPart { pts: number[]; closed: boolean; fill?: string; stroke?: string; width?: number; }

const INK = "#5e5040", PAPER = "#f1e9d2", SHADE = "#c7b694", SNOW = "#ffffff", LEAF = "#7f9d64", LEAF_DARK = "#4c653a", PINE = "#5d7d50", TRUNK = "#6b5136", WATER = "#4f7fa3";

const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 12) => {
  const out: number[] = [];
  for (let k = 0; k <= n; k++) { const a = a0 + ((a1 - a0) * k) / n; out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
  return out;
};

export const SYMBOLS: Record<string, SymbolPart[]> = {
  mountain: [
    { pts: [-0.5, 0, -0.05, -1, 0.5, 0], closed: true, fill: PAPER },
    { pts: [-0.05, -1, 0.5, 0, 0.12, 0, 0.02, -0.5], closed: true, fill: SHADE },
    { pts: [-0.5, 0, -0.05, -1, 0.5, 0], closed: false, stroke: INK, width: 0.06 },
  ],
  "snowy-mountain": [
    { pts: [-0.5, 0, -0.05, -1, 0.5, 0], closed: true, fill: PAPER },
    { pts: [-0.05, -1, 0.5, 0, 0.12, 0, 0.02, -0.5], closed: true, fill: SHADE },
    { pts: [-0.05, -1, -0.2, -0.67, -0.1, -0.73, 0.0, -0.65, 0.115, -0.7], closed: true, fill: SNOW, stroke: INK, width: 0.03 },
    { pts: [-0.5, 0, -0.05, -1, 0.5, 0], closed: false, stroke: INK, width: 0.06 },
  ],
  hill: [
    { pts: arc(0, 0, 0.5, 0.55, Math.PI, 2 * Math.PI), closed: true, fill: PAPER },
    { pts: [...arc(0, 0, 0.5, 0.55, 1.5 * Math.PI, 2 * Math.PI, 6), 0.1, 0], closed: true, fill: SHADE },
    { pts: arc(0, 0, 0.5, 0.55, Math.PI, 2 * Math.PI), closed: false, stroke: INK, width: 0.06 },
  ],
  volcano: [
    { pts: [-0.5, 0, -0.13, -0.8, 0.13, -0.8, 0.5, 0], closed: true, fill: PAPER },
    { pts: [0.13, -0.8, 0.5, 0, 0.15, 0, 0.05, -0.45], closed: true, fill: SHADE },
    { pts: [-0.5, 0, -0.13, -0.8, 0.13, -0.8, 0.5, 0], closed: false, stroke: INK, width: 0.06 },
    { pts: [-0.13, -0.8, 0, -0.72, 0.13, -0.8], closed: false, stroke: "#b8452a", width: 0.07 },
    { pts: [0, -0.86, -0.08, -0.95, 0.04, -1], closed: false, stroke: "#8c8c8c", width: 0.04 },
  ],
  tree: [
    { pts: [0, 0, 0, -0.38], closed: false, stroke: TRUNK, width: 0.08 },
    { pts: arc(0, -0.62, 0.34, 0.36, 0, 2 * Math.PI, 16), closed: true, fill: LEAF, stroke: LEAF_DARK, width: 0.05 },
  ],
  pine: [
    { pts: [0, 0, 0, -0.18], closed: false, stroke: TRUNK, width: 0.08 },
    { pts: [-0.3, -0.16, 0, -1, 0.3, -0.16], closed: true, fill: PINE, stroke: LEAF_DARK, width: 0.05 },
  ],
  palm: [
    { pts: [0, 0, 0.05, -0.4, 0.12, -0.78], closed: false, stroke: TRUNK, width: 0.07 },
    { pts: [-0.3, -0.68, 0.12, -0.8, 0.48, -0.66], closed: false, stroke: LEAF_DARK, width: 0.08 },
    { pts: [-0.15, -0.98, 0.12, -0.8, 0.38, -1], closed: false, stroke: LEAF_DARK, width: 0.08 },
  ],
  reeds: [
    { pts: [-0.45, 0, 0.45, 0], closed: false, stroke: WATER, width: 0.05 },
    { pts: [-0.22, 0, -0.28, -0.6], closed: false, stroke: LEAF_DARK, width: 0.05 },
    { pts: [0, 0, 0, -0.85], closed: false, stroke: LEAF_DARK, width: 0.05 },
    { pts: [0.22, 0, 0.3, -0.62], closed: false, stroke: LEAF_DARK, width: 0.05 },
  ],
};

/** Built-in symbols in the order the editor lists them. */
export const SYMBOL_NAMES = Object.keys(SYMBOLS);

/** Default symbol height in map units, when `size=` is not given: 1 % of the map's longer side. */
export function defaultStampSize(m: Pick<MapModel, "width" | "height">): number { return Math.max(m.width, m.height) / 100; }

/** The height of a stamp's symbols in map units. */
export function stampSize(f: Feature, m: Pick<MapModel, "width" | "height">): number {
  const s = Number(f.attrs.size); return s > 0 ? s : defaultStampSize(m);
}

/** Each placed symbol varies a little in size (0.85–1.15), the same every time: hashed from its position. */
export function stampJitter(x: number, y: number): number {
  let h = (Math.round(x * 10) * 73856093) ^ (Math.round(y * 10) * 19349663); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h ^= h >>> 15;
  return 0.85 + ((h >>> 0) % 1000) / 1000 * 0.3;
}

/**
 * Points for a scatter stroke: symbols spread over the area a round brush of `radius` sweeps along
 * `stroke`, at least `spacing` apart from each other and from `existing` points. Deterministic for a
 * given stroke.
 */
export function scatterPoints(stroke: number[], radius: number, spacing: number, existing: number[] = []): number[] {
  const rnd = randomFor(Math.round(stroke[0] * 7 + stroke[1] * 13) >>> 0, "scatter");
  const out: number[] = []; const near = existing.slice();
  const free = (x: number, y: number) => { for (let i = 0; i < near.length; i += 2) if ((near[i] - x) ** 2 + (near[i + 1] - y) ** 2 < spacing * spacing) return false; return true; };
  const tryAt = (cx: number, cy: number) => {
    const tries = Math.max(4, Math.ceil((radius / spacing) ** 2 * 3));
    for (let k = 0; k < tries; k++) {
      const a = rnd() * Math.PI * 2, r = radius * Math.sqrt(rnd());
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      if (free(x, y)) { out.push(x, y); near.push(x, y); }
    }
  };
  tryAt(stroke[0], stroke[1]);
  let carry = 0; // sample the path every half spacing
  for (let i = 2; i + 1 < stroke.length; i += 2) {
    const ax = stroke[i - 2], ay = stroke[i - 1], bx = stroke[i], by = stroke[i + 1]; const L = Math.hypot(bx - ax, by - ay);
    let t = spacing / 2 - carry;
    for (; t <= L; t += spacing / 2) tryAt(ax + ((bx - ax) * t) / L, ay + ((by - ay) * t) / L);
    carry = L - (t - spacing / 2);
  }
  return out.map((v) => Math.round(v * 10) / 10);
}

/** Points of `points` (flat x,y) outside the round brush along `stroke`: what an eraser keeps. */
export function pointsOutside(points: number[], stroke: number[], radius: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], y = points[i + 1]; let hit = false;
    for (let k = 0; k + 1 < stroke.length && !hit; k += 2) {
      const ax = stroke[k], ay = stroke[k + 1]; const bx = stroke[k + 2] ?? ax, by = stroke[k + 3] ?? ay;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      if ((ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 <= radius * radius) hit = true;
    }
    if (!hit) out.push(x, y);
  }
  return out;
}
