// From an edit made on the map to a text edit (ADR 0006): the author's own features are changed in
// place; generated ones get an override with their `at=` position; inherited ones are read-only.
// Engine code: no Obsidian, no DOM.
import type { Feature } from "../model/map.ts";
import { overrideAnchor, translated } from "../geometry/hit.ts";
import pc from "polygon-clipping";
import { TYPES } from "./validator.ts";
import { strokeShape, paint, type PaintResult } from "../geometry/brush.ts";
import { pointsOutside } from "../stamps.ts";
import { contentsOf, parseShift, unshifted } from "../generate/shift.ts";
import { setAttr, setPoints, deleteFeature, upsertOverride, deleteGenerated, quoted, addToLayer, removeOverride, removeOverrideAttr } from "./edit.ts";

export type EditResult = { text: string } | { refused: string };

const round = (v: number) => String(Math.round(v * 10) / 10);

/** The edit override that already applies to a generated feature (the last, if several). */
const applied = (f: Feature) => f.appliedEdits?.[f.appliedEdits.length - 1];

function guard(f: Feature): string | null {
  if (f.section === "inherited") return "This outline comes from the parent map and is read-only here. Change it on the parent map.";
  if (f.locked) return `The layer \`${f.layer}\` is locked (locked=yes), so its features are not changed on the map. Unlock it in the text to change them.`;
  return null;
}

export function renameFeature(text: string, f: Feature, name: string): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: upsertOverride(text, f.id, overrideAnchor(f), [["name", quoted(name)]], undefined, applied(f)) };
  return { text: setAttr(text, f.id, f.type === "label" ? "" : "name", quoted(name)) };
}

export function rerankFeature(text: string, f: Feature, rank: number): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: upsertOverride(text, f.id, overrideAnchor(f), [["rank", String(rank)]], undefined, applied(f)) };
  return { text: setAttr(text, f.id, "rank", String(rank)) };
}

/** Move a feature by (dx, dy) map units. */
export function moveFeature(text: string, f: Feature, dx: number, dy: number): EditResult {
  const g = guard(f); if (g) return { refused: g };
  const isPoint = f.kind === "point" || (f.type === "label" && f.attrs.x !== undefined);
  if (f.section === "generated") {
    const at = overrideAnchor(f); // where the generated feature is, so the override finds it again after regeneration
    const p = unshifted(f, f.points); // overrides apply before a land's shift=
    if (isPoint) return { text: upsertOverride(text, f.id, at, [["x", round(p[0] + dx)], ["y", round(p[1] + dy)]], undefined, applied(f)) };
    return { text: upsertOverride(text, f.id, at, [], translated(p, dx, dy), applied(f)) };
  }
  if (isPoint) {
    const [x, y] = f.type === "label" ? [+f.attrs.x, +f.attrs.y] : [f.points[0], f.points[1]];
    return { text: setAttr(setAttr(text, f.id, "x", round(x + dx)), f.id, "y", round(y + dy)) };
  }
  // an area or line: its points are written into the file (this also makes generated geometry of a named feature hand-drawn)
  return { text: setPoints(text, f.id, translated(f.attrs.shift ? unshifted(f, f.points) : f.points, dx, dy)) };
}

/**
 * Move a landmass with everything on it (slice 7.x): the land gets `shift="dx,dy"` (added to any shift
 * it has), which moves its outline, relief and generated contents; the author's own features on it with
 * coordinates of their own are moved in the text. `features` is everything shown on the map.
 */
export function moveLand(text: string, land: Feature, features: Feature[], dx: number, dy: number): EditResult {
  const g = guard(land); if (g) return { refused: g };
  const [sx, sy] = parseShift(land.attrs.shift) ?? [0, 0];
  const shift = quoted(`${round(sx + dx)},${round(sy + dy)}`);
  let t = land.section === "generated"
    ? upsertOverride(text, land.id, overrideAnchor(land), [["shift", shift]], undefined, applied(land))
    : setAttr(text, land.id, "shift", shift);
  // the author's own features with coordinates of their own (not placed by the generator: those have shift set)
  for (const f of contentsOf(land, features)) {
    if (f.section === "generated" || f.filled || f.locked) continue;
    const r = moveFeature(t, f, dx, dy); if ("text" in r) t = r.text;
  }
  return { text: t };
}

export function deleteFeatureOnMap(text: string, f: Feature): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: deleteGenerated(text, f.id, overrideAnchor(f), f.appliedEdits) };
  return { text: deleteFeature(text, f.id) };
}

/** The layer new lines of a type go into. */
const LINE_LAYER: Record<string, string> = { river: "water", road: "roads", route: "journeys", wall: "streets", border: "political" };

/** A free id for a new feature: `river_1`, `road_2`, ... */
export function freeId(text: string, base: string): string {
  const ids = new Set([...text.matchAll(/^\s*([A-Za-z_][\w-]*) is /gm)].map((m) => m[1]));
  for (let n = 1; ; n++) if (!ids.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** Add a hand-drawn line (river, road, sea route, ...) to its layer, unnamed: generation names it like any other place. */
export function addLine(text: string, type: string, points: number[], attrs: [string, string][] = []): { text: string; id: string } {
  const id = freeId(text, type.replace(/-/g, "_"));
  const head = `${id} is ${type}(${attrs.map(([k, v]) => `${k}=${v}`).join(", ")}):`;
  const lines = [head, ...coordLinesFor(points)];
  const kind = attrs.find(([k]) => k === "kind")?.[1];
  const layer = type === "road" && (kind === "street" || kind === "alley") ? "streets" : LINE_LAYER[type] ?? "drawn"; // a city's streets go with its walls
  return { text: addToLayer(text, layer, lines), id };
}

function coordLinesFor(points: number[]): string[] {
  const out: string[] = []; const r = (v: number) => String(Math.round(v * 10) / 10);
  for (let i = 0; i < points.length; i += 16) { const seg: string[] = []; for (let k = i; k < Math.min(points.length, i + 16); k += 2) seg.push(r(points[k]) + "," + r(points[k + 1])); out.push("  " + seg.join(" ")); }
  return out;
}

/** Move one point of a line or area (index = point number). */
export function moveVertex(text: string, f: Feature, index: number, x: number, y: number): EditResult {
  const p = f.points.slice(); p[index * 2] = x; p[index * 2 + 1] = y;
  return setFeaturePoints(text, f, p);
}

/** Remove one point of a line (keeps at least 2) or area (keeps at least 3). */
export function removeVertex(text: string, f: Feature, index: number): EditResult {
  const min = f.kind === "area" ? 3 : f.kind === "points" ? 1 : 2;
  if (f.points.length / 2 <= min) return { refused: f.kind === "points" ? "This is the group's last symbol: delete the group instead." : `A ${f.kind === "area" ? "shape needs at least 3" : "line needs at least 2"} points.` };
  const p = f.points.slice(); p.splice(index * 2, 2);
  return setFeaturePoints(text, f, p);
}

function setFeaturePoints(text: string, f: Feature, points: number[]): EditResult {
  const g = guard(f); if (g) return { refused: g };
  // generated outlines, and a land's own outline, are written as they are before its shift= moves them
  if (f.section === "generated") return { text: upsertOverride(text, f.id, overrideAnchor(f), [], unshifted(f, points), applied(f)) };
  return { text: setPoints(text, f.id, f.attrs.shift ? unshifted(f, points) : points) };
}

/** What the brush paints (D1): land or water on landmasses and lakes, forest, or districts on a city map. */
export type BrushTarget = "land" | "water" | "forest" | "clear-forest" | "district" | "clear-district" | "region" | "clear-region";

/**
 * Paint a brush stroke (flat x,y in map units, round brush of `radius`) into the file, as one edit.
 * Shapes the stroke touches are joined or cut by polygon operations; the author's own shapes get new
 * points, generated ones an override (ADR 0006), inherited ones are left alone. Land painted over a
 * lake shrinks the lake; water painted inside land makes or grows a lake. With `bounds` (the map's
 * width and height), nothing is painted past the edge of the map.
 */
export function paintFeatures(text: string, features: Feature[], target: BrushTarget, stroke: number[], radius: number, bounds?: [number, number]): EditResult {
  const shape = strokeShape(stroke, radius, bounds);
  if (!shape.length) return { refused: "The brush is outside the map." };
  const minArea = (radius * 0.5) ** 2;
  const editable = (f: Feature) => f.kind === "area" && f.section !== "inherited" && !f.locked && f.points.length >= 6;
  const land = features.filter((f) => f.type === "landmass" && editable(f));
  const byId = new Map(features.map((f) => [f.id, { ...f }]));
  let t = text; let touched = 0;
  // newType: the statement for a new shape, like `forest()` or `sea(kind=lake)`; base: its id
  const apply = (res: PaintResult, base: string, newType: string, layer: string) => {
    for (const [id, pts] of res.changed) { const f = byId.get(id)!; const r = setFeaturePoints(t, f, pts); if ("text" in r) { t = r.text; f.points = pts; touched++; } }
    for (const id of res.removed) { const r = deleteFeatureOnMap(t, byId.get(id)!); byId.delete(id); if ("text" in r) { t = r.text; touched++; } }
    for (const pts of res.created) {
      const id = freeId(t, base); t = addToLayer(t, layer, [`${id} is ${newType}:`, ...coordLinesFor(pts)]); touched++;
      byId.set(id, { id, type: newType.split("(")[0], label: "", section: "layer", layer: null, kind: "area", points: pts, rank: 2, hidden: false, attrs: newType.includes("lake") ? { kind: "lake" } : {}, line: 0 } as Feature);
    }
  };
  const current = (type: string, lake = false) => [...byId.values()].filter((f) => f.type === type && editable(f) && (!lake || f.attrs.kind === "lake"));
  const lakeHoles = (holes: number[][]) => { // each hole joins the lakes it touches, or becomes a new lake
    for (const h of holes) apply(paint(current("sea", true), [[ringOf(h)]], "add", minArea), "lake", "sea(kind=lake)", "terrain");
  };
  try {
    if (target === "land") {
      const r = paint(land, shape, "add", minArea); apply(r, "landmass", "landmass()", "terrain");
      apply(paint(current("sea", true), shape, "erase", minArea), "lake", "sea(kind=lake)", "terrain");
      lakeHoles(r.holes);
    } else if (target === "water") {
      const r = paint(land, shape, "erase", minArea); apply(r, "landmass", "landmass()", "terrain");
      lakeHoles(r.holes);
    } else {
      const type = target.endsWith("forest") ? "forest" : target.endsWith("district") ? "district" : "region";
      let s = shape;
      if (type === "region" && land.length && !target.startsWith("clear-")) { // regions are painted on land only (D5)
        const rings = land.map((f) => [ringOf(f.points)]);
        s = pc.intersection(shape, rings.length > 1 ? pc.union(rings[0], ...rings.slice(1)) : rings[0]) as typeof shape;
        if (!s.length) return { refused: "Regions are painted on land." };
      }
      const layer = type === "forest" ? "terrain" : type === "district" ? "districts" : "political";
      apply(paint(current(type), s, target.startsWith("clear-") ? "erase" : "add", minArea), type, `${type}()`, layer);
    }
  } catch (e) {
    return { refused: `The brush could not join these shapes (${(e as Error).message}).` };
  }
  if (!touched) return { refused: target === "water" || target.startsWith("clear-") ? "Nothing to erase here." : "Nothing changed." };
  return { text: t };
}

const ringOf = (p: number[]): [number, number][] => { const r: [number, number][] = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); r.push(r[0]); return r; };

/**
 * Place stamps (D3): new points of a symbol join the author's stamp group of the same symbol, set and
 * size that has a point within 4 symbol heights, or start a new group `stamp_N` in the `stamps` layer.
 */
export function addStamps(text: string, features: Feature[], symbol: string, set: string | undefined, size: number, points: number[]): { text: string; id: string } | { refused: string } {
  if (!points.length) return { refused: "No room for more symbols here." };
  const sz = Math.round(size * 10) / 10;
  const same = features.filter((f) => f.type === "stamp" && f.section === "layer" && f.attrs.symbol === symbol && (f.attrs.set ?? "") === (set ?? "") && Math.abs(+(f.attrs.size ?? 0) - sz) <= sz * 0.05);
  const reach = (4 * sz) ** 2;
  const near = same.find((f) => { for (let i = 0; i < f.points.length; i += 2) for (let k = 0; k < points.length; k += 2) if ((f.points[i] - points[k]) ** 2 + (f.points[i + 1] - points[k + 1]) ** 2 <= reach) return true; return false; });
  if (near) return { text: setPoints(text, near.id, [...near.points, ...points]), id: near.id };
  const id = freeId(text, "stamp");
  const attrs = [...(set ? [`set=${/^[\w-]+$/.test(set) ? set : quoted(set)}`] : []), `symbol=${/^[\w-]+$/.test(symbol) ? symbol : quoted(symbol)}`, `size=${sz}`];
  return { text: addToLayer(text, "stamps", [`${id} is stamp(${attrs.join(", ")}):`, ...coordLinesFor(points)]), id };
}

/** Erase stamps under a round brush along `stroke`: points are removed, and a group left empty is deleted. */
export function eraseStamps(text: string, features: Feature[], stroke: number[], radius: number): EditResult {
  let t = text; let n = 0;
  for (const f of features) {
    if (f.type !== "stamp" || f.kind !== "points" || f.section === "inherited" || f.locked) continue;
    const keep = pointsOutside(f.points, stroke, radius); if (keep.length === f.points.length) continue;
    const r = keep.length ? setFeaturePoints(t, f, keep) : deleteFeatureOnMap(t, f);
    if ("text" in r) { t = r.text; n++; }
  }
  return n ? { text: t } : { refused: "No symbols to erase here." };
}

/**
 * Place a label (D6) in the `labels` layer: at a point, `label("Text", x=…, y=…)`, or along a curve,
 * `label("Text"):` with its points. Labels are unnamed in the file, as authors write them; the id
 * returned is `label@<line>`.
 */
export function addLabel(text: string, value: string, at: [number, number] | number[]): { text: string; id: string } {
  const r = (v: number) => String(Math.round(v * 10) / 10);
  const stmt = at.length === 2 ? [`label(${quoted(value)}, x=${r(at[0])}, y=${r(at[1])})`] : [`label(${quoted(value)}):`, ...coordLinesFor(at)];
  const t = addToLayer(text, "labels", stmt);
  const old = text.split("\n"), ls = t.split("\n");
  let i = 0; while (i < ls.length && ls[i] === old[i]) i++; // the first changed line: the label, or the new layer's header above it
  if (ls[i]?.trim() !== stmt[0]) i++;
  return { text: t, id: `label@${i + 1}` };
}

/** The layer a feature kept as hand-drawn goes into, by type. */
const KEEP_LAYER: Record<string, string> = { settlement: "political", river: "water", road: "roads", forest: "terrain", sea: "terrain", landmass: "terrain", "mountain-range": "terrain", region: "political", border: "political", district: "districts", wall: "streets" };

/**
 * "Keep as hand-drawn" (ADR 0006, decision 2): a generated feature becomes the author's own, in its
 * layer, with what is shown now (name, kind, rank, geometry), and its overrides are removed.
 * Generation leaves authored settlements, rivers, forests and lakes alone, so they are not made again
 * (M3: measured on Thettana; a delete override would there have removed a neighbouring village).
 * Roads are made again between the same settlements, so a kept road gets a delete override.
 */
export function keepAsDrawn(text: string, f: Feature): { text: string; id: string } | { refused: string } {
  if (f.section !== "generated") return { refused: "Only generated features can be kept as hand-drawn; this one is already in the file." };
  const spec = TYPES[f.type]; if (!spec) return { refused: `Unknown type ${f.type}.` };
  const id = freeId(text, f.type.replace(/-/g, "_"));
  const r = (v: number) => String(Math.round(v * 10) / 10);
  const attrs: string[] = [];
  if (f.label) attrs.push(`name=${quoted(f.label)}`);
  for (const k of ["kind", "width", "size"]) if (f.attrs[k] !== undefined && spec.attrs[k]) attrs.push(`${k}=${/^[\w.-]+$/.test(f.attrs[k]) ? f.attrs[k] : quoted(f.attrs[k])}`);
  if (f.attrs.rank !== undefined) attrs.push(`rank=${f.rank}`);
  let stmt: string[];
  if (f.kind === "point") stmt = [`${id} is ${f.type}(${[...attrs, `x=${r(f.points[0])}`, `y=${r(f.points[1])}`].join(", ")})`];
  else stmt = [`${id} is ${f.type}(${attrs.join(", ")}):`, ...coordLinesFor(f.points)];
  let t = text;
  for (const k of f.appliedEdits ?? []) t = removeOverride(t, k); // the edits that apply to it, found by at=, not by id
  if (f.type === "road") t = deleteGenerated(t, f.id, overrideAnchor(f));
  t = addToLayer(t, KEEP_LAYER[f.type] ?? "drawn", stmt);
  return { text: t, id };
}

/**
 * Link a feature to a note (O3), or unlink it (`link` null): `note=[[link]]` on the author's own feature,
 * in its override for a generated one.
 */
export function setNote(text: string, f: Feature, link: string | null): EditResult {
  const g = guard(f); if (g) return { refused: g };
  const raw = link === null ? null : `[[${link}]]`;
  if (f.section === "generated") {
    if (raw) return { text: upsertOverride(text, f.id, overrideAnchor(f), [["note", raw]], undefined, applied(f)) };
    const k = applied(f); return k ? { text: removeOverrideAttr(text, k, "note") } : { refused: "This feature has no note to unlink." };
  }
  return { text: setAttr(text, f.id, "note", raw) };
}
