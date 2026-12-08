// The land and water brush (D1): a brush stroke becomes a polygon, merged with the shapes under it by
// polygon boolean operations (union to add, difference to erase), so a coastline keeps its detail
// away from the stroke. Uses polygon-clipping (MIT). Engine code: no Obsidian, no DOM.
import pc from "polygon-clipping";
import { simplifyOpen } from "./simplify.ts";

type Ring = [number, number][];
type Poly = Ring[];          // outer ring, then holes
type Multi = Poly[];

/** A shape the brush may change: its id and flat x,y outline (closed implicitly). */
export interface BrushTarget { id: string; points: number[]; }

export interface PaintResult {
  /** New outline for an existing shape, by id. */
  changed: Map<string, number[]>;
  /** Shapes merged into another or erased completely. */
  removed: string[];
  /** New shapes (outer rings) that do not continue an existing one. */
  created: number[][];
  /** Holes left inside a shape (land painted around water, water painted inside land). */
  holes: number[][];
}

const toRing = (p: number[]): Ring => { const r: Ring = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); if (r.length) r.push([r[0][0], r[0][1]]); return r; };
const fromRing = (r: Ring): number[] => {
  const out: number[] = []; const n = r.length > 1 && r[0][0] === r.at(-1)![0] && r[0][1] === r.at(-1)![1] ? r.length - 1 : r.length;
  for (let i = 0; i < n; i++) { // rounded as the file writes them, without repeats
    const x = Math.round(r[i][0] * 10) / 10, y = Math.round(r[i][1] * 10) / 10;
    if (out.length && out[out.length - 2] === x && out[out.length - 1] === y) continue; out.push(x, y);
  }
  if (out.length > 2 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) out.splice(-2, 2);
  return out;
};

/** A closed ring with Douglas–Peucker: the brush's own outline, which is full of tiny facets from its discs. */
function simplifyRing(r: Ring, tol: number): Ring {
  const flat: number[] = []; for (const [x, y] of r) flat.push(x, y);
  const s = simplifyOpen(flat, tol); const out: Ring = [];
  for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i], s[i + 1]]);
  if (out.length < 4) return r;
  if (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1]) out.push([out[0][0], out[0][1]]);
  return out;
}

function circle(x: number, y: number, r: number, n = 20): Ring {
  const ring: Ring = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; ring.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
  ring.push(ring[0]); return ring;
}

/** A stroke of round brush of the given radius along points (flat x,y, map units), as a polygon set. */
export function strokeShape(points: number[], radius: number, bounds?: [number, number]): Multi {
  // the stroke's outline is simplified before it is joined with anything, so the coasts it touches keep every
  // point away from the stroke, and the file gets a few points along it, not hundreds
  const shape = strokeOnly(points, radius).map((poly) => poly.map((r) => simplifyRing(r, radius * 0.06)));
  if (!bounds) return shape;
  const [w, h] = bounds; // nothing is painted past the edge of the map
  return pc.intersection(shape, [[[0, 0], [w, 0], [w, h], [0, h], [0, 0]]]) as Multi;
}

function strokeOnly(points: number[], radius: number): Multi {
  const p = simplifyOpen(points, radius * 0.15);
  const parts: Poly[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) parts.push([circle(p[i], p[i + 1], radius)]);
  for (let i = 0; i + 3 < p.length; i += 2) { // a rectangle along each segment joins the circles
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3]; const L = Math.hypot(bx - ax, by - ay); if (L < 1e-6) continue;
    const nx = (-(by - ay) / L) * radius, ny = ((bx - ax) / L) * radius;
    parts.push([[[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny], [ax + nx, ay + ny]]]);
  }
  if (parts.length === 1) return [parts[0]];
  return pc.union(parts[0], ...parts.slice(1)) as Multi;
}

const area = (r: Ring) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a / 2); };
function bbox(m: Ring[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of m) for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
const overlapBox = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * Paint a stroke onto shapes of one kind. `add` joins the stroke with every shape it touches: the
 * largest keeps its id and the others are removed (merged into it). `erase` cuts the stroke out of
 * every shape it touches; a shape cut in two keeps its id for the largest piece, and the others are
 * created. Holes (for example water painted inside land) are returned for the caller to make lakes.
 * Pieces smaller than `minArea` are dropped.
 */
export function paint(targets: BrushTarget[], stroke: Multi, mode: "add" | "erase", minArea = 0): PaintResult {
  const res: PaintResult = { changed: new Map(), removed: [], created: [], holes: [] };
  const sb = bbox(stroke.map((p) => p[0]));
  const touching = targets.filter((t) => t.points.length >= 6).filter((t) => {
    const ring = toRing(t.points); if (!overlapBox(bbox([ring]), sb)) return false;
    return pc.intersection([ring], stroke).length > 0;
  });
  const holesOf = (m: Multi) => { for (const poly of m) for (const h of poly.slice(1)) if (area(h) >= minArea) res.holes.push(fromRing(h)); };
  if (mode === "add") {
    if (!touching.length) { for (const poly of stroke) res.created.push(fromRing(poly[0])); holesOf(stroke); return res; }
    const merged = pc.union(stroke, ...touching.map((t) => [toRing(t.points)])) as Multi;
    const keep = touching.reduce((a, b) => (area(toRing(a.points)) >= area(toRing(b.points)) ? a : b));
    const pieces = merged.filter((poly) => area(poly[0]) >= minArea).sort((a, b) => area(b[0]) - area(a[0]));
    if (pieces.length) res.changed.set(keep.id, fromRing(pieces[0][0]));
    for (const poly of pieces.slice(1)) res.created.push(fromRing(poly[0]));
    for (const t of touching) if (t !== keep) res.removed.push(t.id);
    holesOf(pieces);
    return res;
  }
  for (const t of touching) {
    const left = (pc.difference([toRing(t.points)], stroke) as Multi).filter((poly) => area(poly[0]) >= minArea).sort((a, b) => area(b[0]) - area(a[0]));
    if (!left.length) { res.removed.push(t.id); continue; }
    res.changed.set(t.id, fromRing(left[0][0]));
    for (const poly of left.slice(1)) res.created.push(fromRing(poly[0]));
    holesOf(left);
  }
  return res;
}

/** The area of a flat x,y outline. */
export function outlineArea(points: number[]): number { return area(toRing(points)); }
