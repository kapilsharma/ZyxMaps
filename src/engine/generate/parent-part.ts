// What a region of a generated world takes from its parent (ADR 0011, issue #12): the parent's land cells and features
// near the region's area, in the region's own units. Made on the main thread from the parent as shown and sent to the
// worker with the region's model; kept apart from region.ts so the plugin's own bundle does not take in the generator.
// Engine code: no Obsidian, no DOM.
import pc from "polygon-clipping";
import type { Feature, MapModel } from "../model/map.ts";
import type { Area } from "../submap.ts";
import { hashString } from "./random.ts";
import { isRandomWorld } from "./pipeline.ts";

/** Area features of the parent that a region takes by cell: who owns each piece of land */
export const REALM_TYPES = ["state", "province", "culture", "religion", "region"];
/** Line and point features of the parent that a region takes as they are, clipped and scaled */
export const LINE_TYPES = ["river", "road"];
export const POINT_TYPES = ["settlement", "marker"];

/**
 * What a region takes from its parent world (ADR 0011), in the region's own units: the parent's land cells near the
 * area (centre, height, biome) and its features there. Made from the parent as shown (its snapshot, with its edits)
 * on the main thread and sent to the worker with the region's model. `hash` joins the region's cache key, so a
 * change to the parent there makes the region again while it is in step 1.
 */
export interface ParentPart {
  /** the parent map's name, for messages */
  name: string;
  /** the area of the parent (parent units) and the scale from parent to region units */
  area: Area; k: number;
  /** the parent's cell size, in region units */
  spacing: number;
  /** the parent's land cells near the area: centres, heights and biomes */
  x: Float32Array; y: Float32Array; h: Float32Array; biome: Uint8Array;
  /** the parent's features near the area, in region units (areas clipped to the area and a margin around it) */
  features: Feature[];
  hash: string;
}

type Ring = [number, number][];
const ring = (p: number[]): Ring => { const r: Ring = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); if (r.length) r.push([r[0][0], r[0][1]]); return r; };
const flat = (r: Ring) => { const out: number[] = []; for (let i = 0; i < r.length - 1; i++) out.push(r[i][0], r[i][1]); return out; };
const r1 = (v: number) => Math.round(v * 10) / 10;

/** A polyline (and its widths) clipped to a rectangle: pieces, each with its widths interpolated at the cuts */
function clipLine(p: number[], widths: number[] | undefined, R: [number, number, number, number]): { points: number[]; widths?: number[] }[] {
  const out: { points: number[]; widths?: number[] }[] = []; let cur: { points: number[]; widths?: number[] } | null = null;
  const w = (i: number) => widths?.[i] ?? 1;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x0 = p[i], y0 = p[i + 1], x1 = p[i + 2], y1 = p[i + 3];
    let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0; let ok = true;
    for (const [pp, q] of [[-dx, x0 - R[0]], [dx, R[2] - x0], [-dy, y0 - R[1]], [dy, R[3] - y0]]) {
      if (pp === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / pp; if (pp < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { cur = null; continue; }
    const wa = w(i / 2) + (w(i / 2 + 1) - w(i / 2)) * t0, wb = w(i / 2) + (w(i / 2 + 1) - w(i / 2)) * t1;
    if (!cur || t0 > 0) { cur = { points: [x0 + t0 * dx, y0 + t0 * dy], ...(widths ? { widths: [wa] } : {}) }; out.push(cur); }
    cur.points.push(x0 + t1 * dx, y0 + t1 * dy); cur.widths?.push(wb);
    if (t1 < 1) cur = null;
  }
  return out.filter((q) => q.points.length >= 4);
}

/**
 * The part of a parent world that a region at `area` takes (ADR 0011), scaled into a region of `width` x `height`.
 * `parent` is the parent as shown: its generated features and terrain, with its edits and moves.
 */
export function parentPart(parent: MapModel, area: Area, width: number, height: number): ParentPart {
  const k = width / area[2];
  const T = parent.terrain;
  const spacing = T?.spacing ?? Math.sqrt((parent.width * parent.height) / 10000);
  const M = spacing * 3; // a margin of parent cells around the area: the noise and the nearest cells reach past the edge
  const box: [number, number, number, number] = [area[0] - M, area[1] - M, area[0] + area[2] + M, area[1] + area[3] + M];
  const inside: [number, number, number, number] = [area[0], area[1], area[0] + area[2], area[1] + area[3]];
  const toX = (x: number) => (x - area[0]) * k, toY = (y: number) => (y - area[1]) * k;
  const scaled = (p: number[]) => { const out: number[] = new Array(p.length); for (let i = 0; i < p.length; i += 2) { out[i] = r1(toX(p[i])); out[i + 1] = r1(toY(p[i + 1])); } return out; };
  // land cells: the centre of each cell polygon
  const xs: number[] = [], ys: number[] = [], hs: number[] = [], bs: number[] = [];
  if (T) for (let c = 0; c + 1 < T.starts.length; c++) {
    let sx = 0, sy = 0; const a = T.starts[c], b = T.starts[c + 1]; const n = (b - a) / 2; if (n < 1) continue;
    for (let i = a; i < b; i += 2) { sx += T.polys[i]; sy += T.polys[i + 1]; }
    const cx = sx / n, cy = sy / n;
    if (cx < box[0] || cx > box[2] || cy < box[1] || cy > box[3]) continue;
    xs.push(toX(cx)); ys.push(toY(cy)); hs.push(T.height[c]); bs.push(T.biome?.[c] ?? 0);
  }
  const boxRing: Ring[] = [[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]]];
  const clipArea = (parts: number[][]): number[][] => {
    const out: number[][] = [];
    for (const p of parts) {
      if (p.length < 6) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
      if (x0 >= box[0] && x1 <= box[2] && y0 >= box[1] && y1 <= box[3]) { out.push(scaled(p)); continue; }
      try { for (const poly of pc.intersection([ring(p)], boxRing) as Ring[][]) out.push(scaled(flat(poly[0]))); } catch { out.push(scaled(p)); }
    }
    return out;
  };
  const features: Feature[] = [];
  const copy = (f: Feature, over: Partial<Feature>): Feature => ({ id: f.id, type: f.type, label: f.label, section: f.section, layer: null, kind: f.kind, points: [], rank: f.rank, hidden: false, attrs: { ...f.attrs }, line: 0, ...over });
  for (const f of parent.features) {
    if (f.kind === "none" || !f.points.length) continue;
    const t = f.type, lake = t === "sea" && f.attrs.kind === "lake";
    if (t === "landmass" || t === "sea" || REALM_TYPES.includes(t)) {
      if (f.kind !== "area") continue;
      const parts = clipArea(f.parts ?? [f.points]); if (!parts.length) continue;
      features.push(copy(f, { kind: "area", points: parts[0], ...(parts.length > 1 ? { parts } : {}), ...(lake ? {} : {}) }));
    } else if (LINE_TYPES.includes(t) && f.kind === "line") {
      clipLine(f.points, f.widths, inside).forEach((piece, i) => {
        const widths = piece.widths && f.mapWidths ? piece.widths.map((v) => Math.round(v * k * 100) / 100) : piece.widths?.map((v) => Math.round(v * 100) / 100);
        features.push(copy(f, { id: i ? `${f.id}_${i + 1}` : f.id, kind: "line", points: scaled(piece.points), ...(widths ? { widths } : {}), ...(f.mapWidths ? { mapWidths: true } : {}) }));
      });
    } else if (POINT_TYPES.includes(t) && f.kind === "point") {
      const [x, y] = f.points; if (x < inside[0] || x > inside[2] || y < inside[1] || y > inside[3]) continue;
      features.push(copy(f, { kind: "point", points: scaled([x, y]) }));
    } else if (t === "stamp" && f.attrs.symbol === "snowy-mountain") { // where the parent has snow on its peaks
      const pts: number[] = []; for (let i = 0; i < f.points.length; i += 2) if (f.points[i] >= box[0] && f.points[i] <= box[2] && f.points[i + 1] >= box[1] && f.points[i + 1] <= box[3]) pts.push(f.points[i], f.points[i + 1]);
      if (pts.length) features.push(copy(f, { kind: "points", points: scaled(pts) }));
    }
  }
  const part: Omit<ParentPart, "hash"> = { name: parent.name, area, k, spacing: spacing * k, x: Float32Array.from(xs), y: Float32Array.from(ys), h: Float32Array.from(hs), biome: Uint8Array.from(bs), features };
  const hash = hashString(JSON.stringify({ ...part, x: xs, y: ys, h: hs, biome: bs })).toString(16).padStart(8, "0");
  return { ...part, hash };
}

/**
 * Whether a map is a region drawn from its parent world (ADR 0011): a region map with an area on a parent that is a
 * random world (judged on the parent's own text: its model as written, without what was generated).
 */
export function isWorldRegion(child: Pick<MapModel, "level" | "area" | "parent">, parentAuthored: MapModel | null): boolean {
  return child.level === "region" && !!child.area && !!child.parent && !!parentAuthored && isRandomWorld(parentAuthored);
}
