// Polyline helpers. Engine code.

/** Chaikin smoothing of an open polyline; the end points stay where they are. */
export function chaikinOpen(p: number[], passes: number): { points: number[] } {
  let cur = p;
  for (let t = 0; t < passes; t++) {
    const n = cur.length / 2; if (n < 3) break;
    const out: number[] = [cur[0], cur[1]];
    for (let i = 0; i < n - 1; i++) {
      const x0 = cur[i * 2], y0 = cur[i * 2 + 1], x1 = cur[i * 2 + 2], y1 = cur[i * 2 + 3];
      if (i > 0) out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1);
      if (i < n - 2) out.push(0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    out.push(cur[cur.length - 2], cur[cur.length - 1]);
    cur = out;
  }
  return { points: cur };
}

/**
 * A tapered line as a closed polygon: offset left and right of the polyline by half the width at each
 * point (widths in map units), with a rounded-off start. Used for rivers (D2), in every renderer.
 */
export function taperPolygon(p: number[], widths: number[]): number[] {
  const n = p.length / 2; if (n < 2) return [];
  const left: number[] = [], right: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let dx = p[b * 2] - p[a * 2], dy = p[b * 2 + 1] - p[a * 2 + 1];
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const w = (widths[i] ?? widths[widths.length - 1]) / 2;
    left.push(p[i * 2] - dy * w, p[i * 2 + 1] + dx * w);
    right.push(p[i * 2] + dy * w, p[i * 2 + 1] - dx * w);
  }
  const out = [...left];
  for (let i = n - 1; i >= 0; i--) out.push(right[i * 2], right[i * 2 + 1]);
  return out;
}

/** Shortest distance from a point to a polyline. */
export function distanceToLine(x: number, y: number, p: ArrayLike<number>): number {
  let best = Infinity;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    const d = Math.hypot(ax + t * dx - x, ay + t * dy - y); if (d < best) best = d;
  }
  if (p.length === 2) best = Math.hypot(p[0] - x, p[1] - y);
  return best;
}

/** Dashes along a polyline (closed: back to the first point): each dash a short polyline. `on` and `off` in map units. */
export function dashed(p: number[], closed: boolean, on: number, off: number): number[][] {
  const pts = closed && p.length >= 4 ? [...p, p[0], p[1]] : p;
  const out: number[][] = []; let cur: number[] | null = []; let left = on, drawing = true;
  cur.push(pts[0], pts[1]);
  for (let i = 2; i + 1 < pts.length; i += 2) {
    let ax = pts[i - 2], ay = pts[i - 1]; const bx = pts[i], by = pts[i + 1]; let L = Math.hypot(bx - ax, by - ay);
    while (L > 0) {
      const step = Math.min(left, L), t = step / L; const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      if (drawing) cur!.push(x, y);
      L -= step; left -= step; ax = x; ay = y;
      if (left <= 1e-9) {
        if (drawing && cur!.length >= 4) out.push(cur!);
        drawing = !drawing; left = drawing ? on : off; cur = drawing ? [x, y] : null;
      }
    }
  }
  if (drawing && cur && cur.length >= 4) out.push(cur);
  return out;
}
