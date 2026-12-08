// Hit-testing for the editor: which feature is under a point. Engine code.
import type { Feature } from "../model/map.ts";
import { labelPoint } from "../model/map.ts";
import { pointInPolygon } from "./polygon.ts";
import { distanceToLine } from "./line.ts";

/** Where a feature is "at" for overrides and selection: its point, the middle of a line, or a point inside an area. */
export function anchorOf(f: Feature): [number, number] | null {
  if (f.type === "label" && f.attrs.x !== undefined) return [+f.attrs.x, +f.attrs.y];
  if (f.kind === "line") { const n = f.points.length / 2, i = Math.floor(n / 2) * 2; return [f.points[i], f.points[i + 1]]; }
  return labelPoint(f);
}

/**
 * Where an override of a generated feature says the feature is (ADR 0006): its anchor, and for a line
 * also its two ends, as `at="start middle end"`. A line is known by where it runs from and to; one
 * middle point is ambiguous where roads share a stretch (the M3 experiment).
 */
export function overrideAnchor(f: Feature): number[] {
  const a = anchorOf(f)!;
  const p = f.points; const out = f.kind !== "line" || p.length < 4 ? a : [p[0], p[1], a[0], a[1], p[p.length - 2], p[p.length - 1]];
  // moved with its land (shift=): where the generator put it, which is where the override is matched
  return f.shift ? out.map((v, i) => v - f.shift![i % 2]) : out;
}

/**
 * The feature under (x, y), within `tol` map units. Points and labels win over lines, lines over areas;
 * among areas the smallest wins (a lake over its landmass, a district over the land).
 */
export function hitTest(features: Feature[], x: number, y: number, tol: number): Feature | null {
  let best: Feature | null = null, bd = Infinity;
  for (const f of features) {
    if (f.hidden || f.kind === "none") continue;
    if (f.kind === "point" || f.type === "label") {
      const a = anchorOf(f); if (!a) continue;
      const d = Math.hypot(a[0] - x, a[1] - y);
      if (d <= tol && d < bd) { bd = d; best = f; }
    }
  }
  if (best) return best;
  for (const f of features) { // stamps: the symbol stands on its point, as tall as size=
    if (f.hidden || f.kind !== "points") continue;
    const s = Number(f.attrs.size) || 0;
    for (let i = 0; i < f.points.length; i += 2) {
      const px = f.points[i], py = f.points[i + 1];
      if (Math.abs(x - px) <= Math.max(tol, s / 2) && y >= py - s - tol && y <= py + tol) { const d = Math.hypot(x - px, y - (py - s / 2)); if (d < bd) { bd = d; best = f; } }
    }
  }
  if (best) return best;
  for (const f of features) {
    if (f.hidden || f.kind !== "line") continue;
    const d = distanceToLine(x, y, f.points);
    if (d <= tol && d < bd) { bd = d; best = f; }
  }
  if (best) return best;
  let bestArea = Infinity;
  for (const f of features) {
    if (f.hidden || f.kind !== "area" || !pointInPolygon(x, y, f.points)) continue;
    const a = Math.abs(area(f.points));
    if (a < bestArea) { bestArea = a; best = f; }
  }
  return best;
}

function area(p: number[]) { let s = 0; const n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) s += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]; return s / 2; }

/** Move all points of a feature by (dx, dy). */
export function translated(points: number[], dx: number, dy: number): number[] {
  return points.map((v, i) => v + (i % 2 ? dy : dx));
}
