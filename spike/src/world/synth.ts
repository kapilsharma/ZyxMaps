// Synthetic "world" for the renderer spike. Throwaway: simple value-noise fBm,
// marching squares for coastlines and lakes, steepest-descent rivers.
// No Obsidian imports.

export type Ring = Float32Array; // x0,y0,x1,y1,... closed implicitly
export type Polyline = Float32Array;

export interface Land { outer: Ring; holes: Ring[]; bbox: [number, number, number, number]; }

export interface Marker { x: number; y: number; kind: 0 | 1 | 2; tier: number; } // 0 village, 1 mountain, 2 tree
export interface Label { x: number; y: number; text: string; tier: number; }

export interface World {
  width: number; height: number; seed: number;
  rings: Ring[];          // every coastline and lake shore ring
  lands: Land[];          // outer rings with their holes (lakes)
  rivers: Polyline[];
  markers: Marker[];
  labels: Label[];
  stats: { vertices: number; riverVertices: number; genMs: number };
  elevation: { w: number; h: number; cell: number; data: Float32Array };
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

let GAIN = 0.66;
export function setGain(g: number) { GAIN = g; }
function fbm(x: number, y: number, seed: number, oct: number) {
  let s = 0, amp = 0.5, f = 1, norm = 0; const gain = GAIN;
  for (let o = 0; o < oct; o++) {
    s += amp * valueNoise(x * f, y * f, seed + o * 1013);
    norm += amp; amp *= gain; f *= 2.03;
  }
  return s / norm;
}

/** Marching squares on a grid; returns closed rings around cells with v > level. Border must be below level. */
export function contourRings(v: Float32Array, W: number, H: number, level: number, cell: number): Ring[] {
  const inside = (i: number, j: number) => v[j * W + i] > level;
  const edgePoint = (id: number): [number, number] => {
    if (id < W * H) { // horizontal edge between (i,j) and (i+1,j)
      const j = Math.floor(id / W), i = id - j * W;
      const a = v[j * W + i], b = v[j * W + i + 1];
      const t = (level - a) / (b - a);
      return [(i + t) * cell, j * cell];
    }
    const k = id - W * H; const j = Math.floor(k / W), i = k - j * W; // vertical between (i,j) and (i,j+1)
    const a = v[j * W + i], b = v[(j + 1) * W + i];
    const t = (level - a) / (b - a);
    return [i * cell, (j + t) * cell];
  };
  // next[startEdge] = endEdge
  const next = new Map<number, number>();
  const hE = (i: number, j: number) => j * W + i;
  const vE = (i: number, j: number) => W * H + j * W + i;
  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const tl = inside(i, j), tr = inside(i + 1, j), br = inside(i + 1, j + 1), bl = inside(i, j + 1);
      const c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const T = hE(i, j), B = hE(i, j + 1), L = vE(i, j), R = vE(i + 1, j);
      // Edges as [edge, cornerA, cornerB] to orient segments: inside on the right (screen coords).
      const corners: Record<string, [number, number, boolean]> = {
        tl: [i, j, tl], tr: [i + 1, j, tr], br: [i + 1, j + 1, br], bl: [i, j + 1, bl],
      };
      const pairs: [number, number][] = [];
      switch (c) {
        case 1: case 14: pairs.push([L, B]); break;
        case 2: case 13: pairs.push([B, R]); break;
        case 3: case 12: pairs.push([L, R]); break;
        case 4: case 11: pairs.push([T, R]); break;
        case 6: case 9: pairs.push([T, B]); break;
        case 7: case 8: pairs.push([L, T]); break;
        case 5: case 10: {
          const center = (v[j * W + i] + v[j * W + i + 1] + v[(j + 1) * W + i] + v[(j + 1) * W + i + 1]) / 4 > level;
          // case 5: tr & bl inside; case 10: tl & br inside
          if ((c === 5) === center) { pairs.push([L, T], [B, R]); } // connected inside: cut off outside corners tl, br
          else { pairs.push([L, B], [T, R]); }
          break;
        }
      }
      for (const [a, b] of pairs) {
        const pa = edgePoint(a), pb = edgePoint(b);
        const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
        // pick a corner of the cell not on the segment line and test its side & insideness
        let sideOk = true;
        for (const k of ["tl", "tr", "br", "bl"]) {
          const [cx, cy, ins] = corners[k];
          const cr = dx * (cy * cell - pa[1]) - dy * (cx * cell - pa[0]);
          if (Math.abs(cr) < 1e-9) continue;
          // the corner nearest the segment midpoint decides (robust for saddles)
          sideOk = (cr > 0) === ins;
          const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2;
          let best = Infinity, bestOk = sideOk;
          for (const k2 of ["tl", "tr", "br", "bl"]) {
            const [x2, y2, ins2] = corners[k2];
            const cr2 = dx * (y2 * cell - pa[1]) - dy * (x2 * cell - pa[0]);
            if (Math.abs(cr2) < 1e-9) continue;
            const d = (x2 * cell - mx) ** 2 + (y2 * cell - my) ** 2;
            if (d < best) { best = d; bestOk = (cr2 > 0) === ins2; }
          }
          sideOk = bestOk;
          break;
        }
        if (sideOk) next.set(a, b); else next.set(b, a);
      }
    }
  }
  const rings: Ring[] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const pts: number[] = [];
    let e = start;
    let guard = 0;
    while (!seen.has(e)) {
      seen.add(e);
      const p = edgePoint(e); pts.push(p[0], p[1]);
      const n = next.get(e);
      if (n === undefined) break;
      e = n;
      if (++guard > 10_000_000) break;
    }
    if (pts.length >= 6) rings.push(new Float32Array(pts));
  }
  return rings;
}

export function signedArea(r: Ring) {
  let a = 0; const n = r.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return a / 2;
}
export function bboxOf(r: Float32Array): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) { const x = r[i], y = r[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export function pointInRing(x: number, y: number, r: Ring) {
  let c = false; const n = r.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = r[i * 2], yi = r[i * 2 + 1], xj = r[j * 2], yj = r[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function assembleLands(rings: Ring[]): Land[] {
  // Outer rings and holes have opposite orientation. The sign of the largest ring is "outer".
  let big = rings[0]; for (const r of rings) if (r.length > big.length) big = r;
  const outerSign = Math.sign(signedArea(big));
  const lands: Land[] = []; const holes: Ring[] = [];
  for (const r of rings) {
    if (Math.sign(signedArea(r)) === outerSign) lands.push({ outer: r, holes: [], bbox: bboxOf(r) });
    else holes.push(r);
  }
  for (const h of holes) {
    const x = h[0], y = h[1];
    let host: Land | null = null; let hostArea = Infinity;
    for (const l of lands) {
      const b = l.bbox; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (pointInRing(x + 1e-3, y + 1e-3, l.outer)) {
        const a = (b[2] - b[0]) * (b[3] - b[1]);
        if (a < hostArea) { hostArea = a; host = l; }
      }
    }
    if (host) host.holes.push(h);
  }
  return lands;
}

const SYL_A = ["ka", "tho", "ze", "ny", "ar", "ul", "mi", "ra", "sel", "dor", "ven", "lo", "is", "tan", "qu", "er", "bal", "fen", "or", "yth"];
const SYL_B = ["na", "ra", "th", "mar", "dun", "wick", "holm", "ia", "os", "en", "ford", "gard", "mere", "vale", "x", "ton"];
export function makeName(rnd: () => number) {
  const n = 1 + Math.floor(rnd() * 2);
  let s = ""; for (let i = 0; i < n; i++) s += SYL_A[Math.floor(rnd() * SYL_A.length)];
  s += SYL_B[Math.floor(rnd() * SYL_B.length)];
  return s[0].toUpperCase() + s.slice(1);
}

/** Midpoint subdivision with a small jitter, to reach a realistic vertex density. */
export function densify(r: Ring, levels: number, rnd: () => number, jitter = 0.3): Ring {
  let cur = r;
  for (let l = 0; l < levels; l++) {
    const n = cur.length / 2; const out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const x0 = cur[i * 2], y0 = cur[i * 2 + 1], x1 = cur[j * 2], y1 = cur[j * 2 + 1];
      const dx = x1 - x0, dy = y1 - y0; const k = (rnd() - 0.5) * jitter;
      out[i * 4] = x0; out[i * 4 + 1] = y0; out[i * 4 + 2] = (x0 + x1) / 2 - dy * k; out[i * 4 + 3] = (y0 + y1) / 2 + dx * k;
    }
    cur = out;
  }
  return cur;
}

export interface SynthOptions { jitter?: number; densify?: number; seed?: number; gridW?: number; gridH?: number; rivers?: number; markers?: number; labels?: number; }

export function generateWorld(o: SynthOptions = {}): World {
  const t0 = performance.now();
  const seed = o.seed ?? 4821;
  const width = 4096, height = 2048;
  const W = o.gridW ?? 1650, H = o.gridH ?? 825;
  const cell = width / (W - 1);
  const v = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = i / W, y = j / H;
      let e = fbm(x * 8, y * 4, seed, 11);
      e += 0.18 * (fbm(x * 2, y * 1, seed + 77, 3) - 0.5);
      // keep the border as sea
      const bx = Math.min(i, W - 1 - i) / (W * 0.06), by = Math.min(j, H - 1 - j) / (H * 0.08);
      const edge = Math.min(1, bx, by);
      e = e * edge - (1 - edge) * 0.5;
      if (i === 0 || j === 0 || i === W - 1 || j === H - 1) e = -1;
      v[j * W + i] = e;
    }
  }
  const level = 0.52;
  const rndD = mulberry32(seed ^ 0x5eed);
  const rings = contourRings(v, W, H, level, cell).map((r) => densify(r, o.densify ?? 2, rndD, o.jitter ?? 0.3));
  const lands = assembleLands(rings);
  let vertices = 0; for (const r of rings) vertices += r.length / 2;

  const rnd = mulberry32(seed);
  const elevAt = (x: number, y: number) => {
    const i = Math.min(W - 1, Math.max(0, Math.round(x / cell))), j = Math.min(H - 1, Math.max(0, Math.round(y / cell)));
    return v[j * W + i];
  };
  // Rivers: steepest descent from random high land.
  const rivers: Polyline[] = [];
  let riverVertices = 0;
  const step = 4; // grid cells per step
  let attempts = 0;
  while (rivers.length < (o.rivers ?? 500) && attempts < 200000) {
    attempts++;
    let i = Math.floor(rnd() * W), j = Math.floor(rnd() * H);
    if (v[j * W + i] < level + 0.08) continue;
    const pts: number[] = [i * cell, j * cell];
    for (let s = 0; s < 40; s++) {
      let bi = i, bj = j, bv = v[j * W + i] + 0.004; // allow slight uphill to cross flats
      for (let dj = -step; dj <= step; dj += step) for (let di = -step; di <= step; di += step) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const nv = v[nj * W + ni] + (rnd() - 0.5) * 0.002;
        if (nv < bv) { bv = nv; bi = ni; bj = nj; }
      }
      if (bi === i && bj === j) break;
      i = bi; j = bj;
      pts.push(i * cell + (rnd() - 0.5) * cell, j * cell + (rnd() - 0.5) * cell);
      if (v[j * W + i] < level) break;
    }
    if (pts.length < 16) continue;
    // one Chaikin pass for smoothness
    const sm: number[] = [pts[0], pts[1]];
    for (let k = 0; k < pts.length - 2; k += 2) {
      const x0 = pts[k], y0 = pts[k + 1], x1 = pts[k + 2], y1 = pts[k + 3];
      sm.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    sm.push(pts[pts.length - 2], pts[pts.length - 1]);
    rivers.push(new Float32Array(sm));
    riverVertices += sm.length / 2;
  }

  const markers: Marker[] = [];
  const tierOf = (r: number) => (r < 0.02 ? 0 : r < 0.1 ? 1 : r < 0.4 ? 2 : 3);
  while (markers.length < (o.markers ?? 5000)) {
    const x = rnd() * width, y = rnd() * height;
    const e = elevAt(x, y);
    if (e <= level + 0.005) continue;
    const kind = e > level + 0.12 ? 1 : e > level + 0.05 && rnd() < 0.6 ? 2 : 0;
    markers.push({ x, y, kind: kind as 0 | 1 | 2, tier: tierOf(rnd()) });
  }
  const labels: Label[] = [];
  const villages = markers.filter((m) => m.kind === 0);
  for (let k = 0; k < (o.labels ?? 1000); k++) {
    const m = villages[k % villages.length];
    labels.push({ x: m.x, y: m.y - 6, text: makeName(rnd), tier: k < 30 ? 0 : k < 120 ? 1 : k < 400 ? 2 : 3 });
  }
  return {
    width, height, seed, rings, lands, rivers, markers, labels,
    stats: { vertices, riverVertices, genMs: performance.now() - t0 },
    elevation: { w: W, h: H, cell, data: v },
  };
}
