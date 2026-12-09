// A curve for an area's name (issue #9): states are named along their length, gently bowed, as on Azgaar's maps
// and old atlases. Ours: Azgaar finds the path with rays from the state's pole of inaccessibility; here the path
// runs through a point well inside the area, along its long axis (turned no more than 25° from level, so it
// reads), between where that axis leaves the area. Engine code.
import { labelAnchor } from "./polygon.ts";

const MAX_TILT = (25 * Math.PI) / 180;

function inside(p: number[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * The path a realm's name follows (flat x,y, left to right), and the room it gives: its length. Null when the area
 * is too small for a path.
 */
export function realmLabelPath(outline: number[]): { path: number[]; length: number } | null {
  // a long outline is thinned to about 400 points: the path needs no more
  const stride = Math.max(1, Math.ceil(outline.length / 2 / 400));
  const points = stride > 1 ? outline.filter((_, i) => i % (2 * stride) < 2) : outline;
  const n = points.length / 2; if (n < 3) return null;
  const at = labelAnchor(points); if (!at) return null;
  // the long axis: from the spread of the outline's points
  let mx = 0, my = 0; for (let i = 0; i < points.length; i += 2) { mx += points[i]; my += points[i + 1]; } mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < points.length; i += 2) { const dx = points[i] - mx, dy = points[i + 1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  if (angle > Math.PI / 2) angle -= Math.PI; if (angle < -Math.PI / 2) angle += Math.PI;
  angle = Math.max(-MAX_TILT, Math.min(MAX_TILT, angle));
  const ux = Math.cos(angle), uy = Math.sin(angle);
  // walk out both ways from the anchor until the axis leaves the area
  let w = 0, h = 0; for (let i = 0; i < points.length; i += 2) { w = Math.max(w, Math.abs(points[i] - mx)); h = Math.max(h, Math.abs(points[i + 1] - my)); }
  const step = Math.max(w, h) / 40 || 1;
  const reach = (dir: number) => { let d = 0; while (d < 2 * Math.max(w, h) && inside(points, at[0] + dir * ux * (d + step), at[1] + dir * uy * (d + step))) d += step; return d; };
  const a = reach(-1), b = reach(1);
  const length = (a + b) * 0.8; if (length < step * 4) return null;
  // centred where the room is, bowed upward by a twentieth of its length
  const cx = at[0] + ((b - a) / 2) * ux, cy = at[1] + ((b - a) / 2) * uy;
  const bow = length / 20, nx = uy, ny = -ux; // the normal pointing up the page
  const path: number[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8 - 0.5; const lift = bow * (1 - 4 * t * t);
    path.push(cx + t * length * ux + lift * nx, cy + t * length * uy + lift * ny);
  }
  return { path, length };
}

/** A realm name's size in map units: as large as its path allows, within limits that keep it a label */
export function realmLabelSize(label: string, length: number, mapWidth: number): number {
  const chars = Math.max(3, label.length);
  return Math.max(mapWidth * 0.004, Math.min(length / (chars * 0.75), mapWidth * 0.022));
}
