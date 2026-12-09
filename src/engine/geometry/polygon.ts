// Polygon helpers. Engine code.

export function pointInPolygon(x: number, y: number, p: ArrayLike<number>) {
  let c = false; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], yi = p[i * 2 + 1], xj = p[j * 2], yj = p[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function edgeDistance(x: number, y: number, p: ArrayLike<number>) {
  let best = Infinity; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = p[j * 2], ay = p[j * 2 + 1], dx = p[i * 2] - ax, dy = p[i * 2 + 1] - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    const qx = ax + t * dx - x, qy = ay + t * dy - y; const d = qx * qx + qy * qy; if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * A point well inside a polygon, for its label: the sampled point farthest from the edges
 * (an approximate "pole of inaccessibility"). Coarse grid, then two finer passes around the best cell.
 */
export function labelAnchor(outline: ArrayLike<number>): [number, number] {
  // a long outline (a smoothed coast of thousands of points) is thinned to about 400: a label needs no more, and
  // each of the 1,875 probes below tests every point
  const stride = Math.max(1, Math.ceil(outline.length / 2 / 400));
  let p: ArrayLike<number> = outline;
  if (stride > 1) { const q: number[] = []; for (let i = 0; i < outline.length; i += 2 * stride) q.push(outline[i], outline[i + 1]); p = q; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  let best: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2], bestD = -1;
  let cx = best[0], cy = best[1], w = x1 - x0, h = y1 - y0;
  for (let pass = 0; pass < 3; pass++) {
    const N = 24;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = cx - w / 2 + (w * i) / N, y = cy - h / 2 + (h * j) / N;
      if (!pointInPolygon(x, y, p)) continue;
      const d = edgeDistance(x, y, p); if (d > bestD) { bestD = d; best = [x, y]; }
    }
    cx = best[0]; cy = best[1]; w /= 6; h /= 6;
  }
  return best;
}

/**
 * The outline of an area as open runs, leaving out edges that lie on the map border
 * (where a child map's inherited outline was clipped: not a real coast).
 */
export function outlineRuns(p: ArrayLike<number>, W: number, H: number, eps = 0.05): number[][] {
  const n = p.length / 2; const on = (x: number, v: number) => Math.abs(x - v) < eps;
  const border = (i: number, j: number) => {
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
    return (on(ax, 0) && on(bx, 0)) || (on(ay, 0) && on(by, 0)) || (on(ax, W) && on(bx, W)) || (on(ay, H) && on(by, H));
  };
  let start = 0; while (start < n && !border((start + n - 1) % n, start)) start++;
  if (start === n) { const all = Array.from(p); return [[...all, all[0], all[1]]]; } // no border edge: one closed run
  const runs: number[][] = []; let cur: number[] | null = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, j = (i + 1) % n;
    if (border(i, j)) { cur = null; continue; }
    if (!cur) { cur = [p[i * 2], p[i * 2 + 1]]; runs.push(cur); }
    cur.push(p[j * 2], p[j * 2 + 1]);
  }
  return runs;
}
