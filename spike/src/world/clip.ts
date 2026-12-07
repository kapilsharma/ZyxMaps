// Clip parent geometry to a rectangle and convert it to child coordinates. No Obsidian imports.
import type { Land, Ring } from "./synth.ts";

export type Rect = [number, number, number, number]; // x0, y0, x1, y1

/** Sutherland–Hodgman: polygon ∩ axis-aligned rect. May leave edges along the rect border. */
export function clipRing(r: Ring | number[], R: Rect): number[] {
  let pts = Array.from(r);
  const edges: [(x: number, y: number) => boolean, (ax: number, ay: number, bx: number, by: number) => [number, number]][] = [
    [(x) => x >= R[0], (ax, ay, bx, by) => [R[0], ay + ((by - ay) * (R[0] - ax)) / (bx - ax)]],
    [(x) => x <= R[2], (ax, ay, bx, by) => [R[2], ay + ((by - ay) * (R[2] - ax)) / (bx - ax)]],
    [(_, y) => y >= R[1], (ax, ay, bx, by) => [ax + ((bx - ax) * (R[1] - ay)) / (by - ay), R[1]]],
    [(_, y) => y <= R[3], (ax, ay, bx, by) => [ax + ((bx - ax) * (R[3] - ay)) / (by - ay), R[3]]],
  ];
  for (const [inside, cut] of edges) {
    const out: number[] = []; const n = pts.length / 2; if (!n) break;
    for (let i = 0; i < n; i++) {
      const ax = pts[((i + n - 1) % n) * 2], ay = pts[((i + n - 1) % n) * 2 + 1], bx = pts[i * 2], by = pts[i * 2 + 1];
      const ain = inside(ax, ay), bin = inside(bx, by);
      if (bin) { if (!ain) out.push(...cut(ax, ay, bx, by)); out.push(bx, by); }
      else if (ain) out.push(...cut(ax, ay, bx, by));
    }
    pts = out;
  }
  return pts.length >= 6 ? pts : [];
}

/** Liang–Barsky per segment; returns the pieces of a polyline inside the rect. */
export function clipPolyline(p: ArrayLike<number>, R: Rect): number[][] {
  const pieces: number[][] = []; let cur: number[] | null = null;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x0 = p[i], y0 = p[i + 1], x1 = p[i + 2], y1 = p[i + 3];
    let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0; let ok = true;
    for (const [pp, q] of [[-dx, x0 - R[0]], [dx, R[2] - x0], [-dy, y0 - R[1]], [dy, R[3] - y0]]) {
      if (pp === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / pp; if (pp < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { cur = null; continue; }
    const ax = x0 + t0 * dx, ay = y0 + t0 * dy, bx = x0 + t1 * dx, by = y0 + t1 * dy;
    if (!cur || t0 > 0) { cur = [ax, ay]; pieces.push(cur); }
    cur.push(bx, by);
    if (t1 < 1) cur = null;
  }
  return pieces.filter((q) => q.length >= 4);
}

export interface ChildGeom { lands: { outer: number[]; holes: number[][] }[]; rivers: number[][]; }

/** Clip lands and rivers to R and map to child coords: (p - R.xy) * k. */
export function clipToChild(lands: Land[], rivers: ArrayLike<number>[], R: Rect, k: number): ChildGeom {
  const tx = (a: number[]) => a.map((v, i) => (v - (i % 2 ? R[1] : R[0])) * k);
  const out: ChildGeom = { lands: [], rivers: [] };
  for (const l of lands) {
    const b = l.bbox; if (b[2] < R[0] || b[0] > R[2] || b[3] < R[1] || b[1] > R[3]) continue;
    const o = clipRing(l.outer, R); if (!o.length) continue;
    const holes = l.holes.map((h) => clipRing(h, R)).filter((h) => h.length).map(tx);
    out.lands.push({ outer: tx(o), holes });
  }
  for (const r of rivers) for (const piece of clipPolyline(r, R)) out.rivers.push(tx(piece));
  return out;
}

/** True if segment a→b lies on the rect border of [0,0,W,H] (an artefact of clipping, not a coast). */
export function onBorder(ax: number, ay: number, bx: number, by: number, W: number, H: number, eps = 1e-3) {
  return (Math.abs(ax) < eps && Math.abs(bx) < eps) || (Math.abs(ay) < eps && Math.abs(by) < eps) || (Math.abs(ax - W) < eps && Math.abs(bx - W) < eps) || (Math.abs(ay - H) < eps && Math.abs(by - H) < eps);
}
