// Heightmap (ADR 0005). Heights run 0-100 with sea level at 20. Built from small steps in the spirit
// of Azgaar's heightmap templates (hill, pit, range, trough, smooth, mask, add), written fresh here.
import type { CellGraph } from "./graph.ts";
import { findCell, neighbours } from "./graph.ts";
import type { Random } from "./random.ts";
import { between, intBetween } from "./random.ts";
import { fbm } from "./noise.ts";

export const SEA_LEVEL = 20;

export type Step =
  | { op: "hill"; count: [number, number]; height: [number, number]; x: [number, number]; y: [number, number]; radius?: number }
  | { op: "pit"; count: [number, number]; height: [number, number]; x: [number, number]; y: [number, number]; radius?: number }
  | { op: "range"; count: [number, number]; height: [number, number]; x: [number, number]; y: [number, number] }
  | { op: "trough"; count: [number, number]; height: [number, number]; x: [number, number]; y: [number, number] }
  | { op: "smooth"; times: number }
  | { op: "mask"; power: number }
  | { op: "add"; value: number; land?: boolean }
  | { op: "noise"; amount: number; scale: number };

/** Parse template text: one step per line, `Hill 1-2 80-95 40-60 30-50 12` (count, height, x %, y %, optional radius in % of the map width). */
export function parseTemplate(text: string): Step[] {
  const range = (s: string): [number, number] => { const [a, b] = s.split("-").map(Number); return [a, b ?? a]; };
  const steps: Step[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim(); if (!l || l.startsWith("#")) continue;
    const [op, ...a] = l.split(/\s+/); const o = op.toLowerCase();
    if (o === "smooth") steps.push({ op: "smooth", times: Number(a[0] ?? 1) });
    else if (o === "mask") steps.push({ op: "mask", power: Number(a[0] ?? 1) });
    else if (o === "add") steps.push({ op: "add", value: Number(a[0]), land: a[1] === "land" });
    else if (o === "noise") steps.push({ op: "noise", amount: Number(a[0] ?? 10), scale: Number(a[1] ?? 6) });
    else if (o === "hill" || o === "pit" || o === "range" || o === "trough") steps.push({ op: o, count: range(a[0]), height: range(a[1]), x: range(a[2]), y: range(a[3]), ...(a[4] ? { radius: Number(a[4]) } : {}) } as Step);
    else throw new Error(`Unknown heightmap step \`${op}\``);
  }
  return steps;
}

/** Built-in templates (our own; numbers in the same spirit as Azgaar's). */
export const TEMPLATES: Record<string, string> = {
  continents: "Hill 1 70-80 25-35 35-65 16\nHill 1 70-80 65-75 35-65 16\nHill 5-7 25-35 10-90 15-85 5\nRange 2-3 20-30 15-85 20-80\nSmooth 1\nMask 2\nNoise 8 5",
  archipelago: "Hill 14-20 28-40 10-90 15-85 3\nRange 2-4 12-20 10-90 20-80\nSmooth 1\nMask 2\nNoise 8 8",
  pangea: "Hill 1 85-95 45-55 45-55 28\nHill 6-9 25-35 25-75 25-75 8\nRange 3-4 25-35 25-75 25-75\nSmooth 1\nMask 1\nNoise 8 5",
  ocean: "Add -10\nNoise 6 4",
};

export interface Heights { h: Float32Array; }

/** A blob around `start`: `height` at the centre, falling to half of sea level at `radius` (in % of the map width). */
function grow(g: CellGraph, h: Float32Array, start: number, height: number, rnd: Random, sign: number, radius = 10) {
  const cells = Math.max(1, ((radius / 100) * g.width) / g.spacing);
  const decay = Math.pow(Math.min(0.95, (SEA_LEVEL / 2) / Math.max(height, SEA_LEVEL)), 1 / cells);
  const change = new Float32Array(g.n); change[start] = height;
  const queue = [start]; let head = 0;
  while (head < queue.length) {
    const c = queue[head++];
    for (const q of neighbours(g, c)) {
      if (change[q]) continue;
      const v = change[c] * decay * between(rnd, 0.9, 1.1);
      if (v < 1) continue;
      change[q] = v; queue.push(q);
    }
  }
  for (let i = 0; i < g.n; i++) h[i] = Math.max(0, Math.min(100, h[i] + sign * change[i]));
}

/** A ridge (or, with sign -1, a trough) from cell a to cell b, spreading down its sides. */
export function ridge(g: CellGraph, h: Float32Array, a: number, b: number, height: number, rnd: Random, sign = 1) {
  return ridgeThrough(g, h, [a, b], height, rnd, sign);
}

/** One ridge through several cells in order (a hand-drawn range): the path is raised once, so segments do not add up. */
export function ridgeThrough(g: CellGraph, h: Float32Array, waypoints: number[], height: number, rnd: Random, sign = 1) {
  const a = waypoints[0];
  const path = [a]; const used = new Uint8Array(g.n); used[a] = 1; let c = a;
  for (const b of waypoints.slice(1)) while (!used[b] && c !== b && path.length < g.n) {
    let best = -1, bd = Infinity;
    for (const q of neighbours(g, c)) {
      if (used[q]) continue;
      const d = (g.x[q] - g.x[b]) ** 2 + (g.y[q] - g.y[b]) ** 2;
      const dd = rnd() > 0.85 ? d / 2 : d; // a little wander
      if (dd < bd) { bd = dd; best = q; }
    }
    if (best < 0) break;
    used[best] = 1; path.push(best); c = best;
  }
  let frontier = path; let v = height;
  const done = new Uint8Array(g.n);
  while (v > 2 && frontier.length) {
    const next: number[] = [];
    for (const c2 of frontier) {
      if (done[c2]) continue; done[c2] = 1;
      h[c2] = Math.max(0, Math.min(100, h[c2] + sign * v * between(rnd, 0.85, 1.15)));
      for (const q of neighbours(g, c2)) if (!done[q]) next.push(q);
    }
    frontier = next; v *= 0.62;
  }
  return path;
}

export function applySteps(g: CellGraph, h: Float32Array, steps: Step[], rnd: Random, seed: number) {
  const cellAt = (xp: number, yp: number) => findCell(g, (xp / 100) * g.width, (yp / 100) * g.height, Math.floor(g.n / 2));
  for (const s of steps) {
    if (s.op === "hill" || s.op === "pit") {
      const k = intBetween(rnd, s.count[0], s.count[1]);
      for (let i = 0; i < k; i++) grow(g, h, cellAt(between(rnd, s.x[0], s.x[1]), between(rnd, s.y[0], s.y[1])), between(rnd, s.height[0], s.height[1]), rnd, s.op === "hill" ? 1 : -1, s.radius);
    } else if (s.op === "range" || s.op === "trough") {
      const k = intBetween(rnd, s.count[0], s.count[1]);
      for (let i = 0; i < k; i++) {
        const a = cellAt(between(rnd, s.x[0], s.x[1]), between(rnd, s.y[0], s.y[1]));
        const b = cellAt(between(rnd, s.x[0], s.x[1]), between(rnd, s.y[0], s.y[1]));
        ridge(g, h, a, b, between(rnd, s.height[0], s.height[1]), rnd, s.op === "range" ? 1 : -1);
      }
    } else if (s.op === "smooth") {
      for (let t = 0; t < s.times; t++) {
        const out = new Float32Array(g.n);
        for (let i = 0; i < g.n; i++) { let sum = h[i] * 2, w = 2; for (const q of neighbours(g, i)) { sum += h[q]; w++; } out[i] = sum / w; }
        h.set(out);
      }
    } else if (s.op === "mask") {
      for (let i = 0; i < g.n; i++) {
        const nx = (2 * g.x[i]) / g.width - 1, ny = (2 * g.y[i]) / g.height - 1;
        const d = Math.min(1, Math.max(Math.abs(nx), Math.abs(ny)) ** 2 * 0.6 + (nx * nx + ny * ny) * 0.4);
        h[i] = h[i] * (1 - d ** (2 / s.power) * 0.85);
      }
    } else if (s.op === "add") {
      for (let i = 0; i < g.n; i++) if (!s.land || h[i] >= SEA_LEVEL) h[i] = Math.max(0, Math.min(100, h[i] + s.value));
    } else if (s.op === "noise") {
      for (let i = 0; i < g.n; i++) h[i] = Math.max(0, Math.min(100, h[i] + (fbm((g.x[i] / g.width) * s.scale, (g.y[i] / g.height) * s.scale * 0.5, seed, 5) - 0.5) * 2 * s.amount));
    }
  }
}
