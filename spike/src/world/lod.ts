// Level of detail: precomputed simplified geometry per zoom band, and marker/label tiers.
import { Ring, Polyline, World, bboxOf } from "./synth.ts";

/** Douglas–Peucker on an open polyline (flat xy array). Returns kept points. */
export function simplifyOpen(p: Float32Array, tol: number): Float32Array {
  const n = p.length / 2;
  if (n <= 2) return p;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];
  const t2 = tol * tol;
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[i * 2] - ax, py = p[i * 2 + 1] - ay;
      let d: number;
      if (L === 0) d = px * px + py * py;
      else { const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L)); const qx = px - t * dx, qy = py - t * dy; d = qx * qx + qy * qy; }
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > t2) { keep[idx] = 1; stack.push(a, idx, idx, b); }
  }
  let m = 0; for (let i = 0; i < n; i++) if (keep[i]) m++;
  const out = new Float32Array(m * 2); let k = 0;
  for (let i = 0; i < n; i++) if (keep[i]) { out[k++] = p[i * 2]; out[k++] = p[i * 2 + 1]; }
  return out;
}

/** Closed ring: split at vertex 0 and n/2, simplify both halves. */
export function simplifyRing(r: Ring, tol: number): Ring | null {
  const n = r.length / 2; if (n < 4) return r;
  const h = Math.floor(n / 2);
  const a = simplifyOpen(r.subarray(0, (h + 1) * 2), tol);
  const bArr = new Float32Array((n - h + 1) * 2); bArr.set(r.subarray(h * 2)); bArr[bArr.length - 2] = r[0]; bArr[bArr.length - 1] = r[1];
  const b = simplifyOpen(bArr, tol);
  const out = new Float32Array(a.length + b.length - 4);
  out.set(a.subarray(0, a.length - 2)); out.set(b.subarray(0, b.length - 2), a.length - 2);
  return out.length >= 6 ? out : null;
}

export interface Band { minZoom: number; tol: number; lands: { outer: Ring; holes: Ring[] }[]; rivers: Polyline[]; vertices: number; }
export interface LodData { s0: number; bands: Band[]; tierZoom: number[]; buildMs: number; }

/** Bands start at zoom 1, 2, 4, 8, 16 (relative to the fit scale s0); the last band is full detail. */
export function buildLod(world: World, s0: number, pxTol = 0.5): LodData {
  const t0 = performance.now();
  const starts = [0, 2, 4, 8, 16];
  const bands: Band[] = starts.map((z, bi) => {
    const minZ = Math.max(1, z);
    if (bi === starts.length - 1) {
      let v = 0; for (const r of world.rings) v += r.length / 2;
      return { minZoom: z, tol: 0, lands: world.lands, rivers: world.rivers, vertices: v };
    }
    const tol = pxTol / (s0 * minZ); // world units for pxTol screen px at the band's lowest zoom
    const minSize = 1.0 / (s0 * minZ); // drop features under ~1 px
    const lands: { outer: Ring; holes: Ring[] }[] = []; let v = 0;
    for (const l of world.lands) {
      const b = l.bbox; if (b[2] - b[0] < minSize && b[3] - b[1] < minSize) continue;
      const outer = simplifyRing(l.outer, tol); if (!outer) continue;
      const holes: Ring[] = [];
      for (const h of l.holes) { const hb = bboxOf(h); if (hb[2] - hb[0] < minSize && hb[3] - hb[1] < minSize) continue; const s = simplifyRing(h, tol); if (s) holes.push(s); }
      lands.push({ outer, holes }); v += outer.length / 2; for (const h of holes) v += h.length / 2;
    }
    const rivers = world.rivers.map((r) => simplifyOpen(r, tol));
    return { minZoom: z, tol, lands, rivers, vertices: v };
  });
  return { s0, bands, tierZoom: [0, 2, 4, 8], buildMs: performance.now() - t0 };
}

export function bandFor(lod: LodData, scale: number) {
  const z = scale / lod.s0; let b = 0;
  for (let i = 0; i < lod.bands.length; i++) if (z >= lod.bands[i].minZoom) b = i;
  return b;
}

/** Time-based fade per tier (Google Maps style): alpha eases to its target over `ms`. */
export class TierFader {
  alpha: number[]; private last = 0; private tierZoom: number[]; private ms: number;
  constructor(tierZoom: number[], ms = 200) { this.tierZoom = tierZoom; this.ms = ms; this.alpha = tierZoom.map((z) => (z <= 1 ? 1 : 0)); }
  update(zoom: number, now: number): boolean {
    const dt = this.last ? now - this.last : 0; this.last = now;
    let moving = false;
    for (let t = 0; t < this.tierZoom.length; t++) {
      const target = zoom >= this.tierZoom[t] ? 1 : 0;
      const a = this.alpha[t];
      if (a !== target) {
        const d = dt / this.ms;
        this.alpha[t] = target > a ? Math.min(1, a + d) : Math.max(0, a - d);
        moving = true;
      }
    }
    return moving;
  }
}
