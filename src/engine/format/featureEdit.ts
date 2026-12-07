// From an edit made on the map to a text edit (ADR 0006): the author's own features are changed in
// place; generated ones get an override with their `at=` position; inherited ones are read-only.
// Engine code: no Obsidian, no DOM.
import type { Feature } from "../model/map.ts";
import { anchorOf, translated } from "../geometry/hit.ts";
import { setAttr, setPoints, deleteFeature, upsertOverride, deleteGenerated, quoted, addToLayer } from "./edit.ts";

export type EditResult = { text: string } | { refused: string };

const round = (v: number) => String(Math.round(v * 10) / 10);

function guard(f: Feature): string | null {
  if (f.section === "inherited") return "This outline comes from the parent map and is read-only here. Change it on the parent map.";
  return null;
}

export function renameFeature(text: string, f: Feature, name: string): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: upsertOverride(text, f.id, anchorOf(f)!, [["name", quoted(name)]]) };
  return { text: setAttr(text, f.id, f.type === "label" ? "" : "name", quoted(name)) };
}

export function rerankFeature(text: string, f: Feature, rank: number): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: upsertOverride(text, f.id, anchorOf(f)!, [["rank", String(rank)]]) };
  return { text: setAttr(text, f.id, "rank", String(rank)) };
}

/** Move a feature by (dx, dy) map units. */
export function moveFeature(text: string, f: Feature, dx: number, dy: number): EditResult {
  const g = guard(f); if (g) return { refused: g };
  const isPoint = f.kind === "point" || (f.type === "label" && f.attrs.x !== undefined);
  if (f.section === "generated") {
    const at = anchorOf(f)!; // where the generated feature is, so the override finds it again after regeneration
    if (isPoint) return { text: upsertOverride(text, f.id, at, [["x", round(f.points[0] + dx)], ["y", round(f.points[1] + dy)]]) };
    return { text: upsertOverride(text, f.id, at, [], translated(f.points, dx, dy)) };
  }
  if (isPoint) {
    const [x, y] = f.type === "label" ? [+f.attrs.x, +f.attrs.y] : [f.points[0], f.points[1]];
    return { text: setAttr(setAttr(text, f.id, "x", round(x + dx)), f.id, "y", round(y + dy)) };
  }
  // an area or line: its points are written into the file (this also makes generated geometry of a named feature hand-drawn)
  return { text: setPoints(text, f.id, translated(f.points, dx, dy)) };
}

export function deleteFeatureOnMap(text: string, f: Feature): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: deleteGenerated(text, f.id, anchorOf(f)!) };
  return { text: deleteFeature(text, f.id) };
}

/** The layer new lines of a type go into. */
const LINE_LAYER: Record<string, string> = { river: "water", road: "roads", route: "story", wall: "streets" };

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
  return { text: addToLayer(text, LINE_LAYER[type] ?? "drawn", lines), id };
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
  const min = f.kind === "area" ? 3 : 2;
  if (f.points.length / 2 <= min) return { refused: `A ${f.kind === "area" ? "shape needs at least 3" : "line needs at least 2"} points.` };
  const p = f.points.slice(); p.splice(index * 2, 2);
  return setFeaturePoints(text, f, p);
}

function setFeaturePoints(text: string, f: Feature, points: number[]): EditResult {
  const g = guard(f); if (g) return { refused: g };
  if (f.section === "generated") return { text: upsertOverride(text, f.id, anchorOf(f)!, [], points) };
  return { text: setPoints(text, f.id, points) };
}
