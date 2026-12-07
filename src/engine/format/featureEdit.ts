// From an edit made on the map to a text edit (ADR 0006): the author's own features are changed in
// place; generated ones get an override with their `at=` position; inherited ones are read-only.
// Engine code: no Obsidian, no DOM.
import type { Feature } from "../model/map.ts";
import { anchorOf, translated } from "../geometry/hit.ts";
import { setAttr, setPoints, deleteFeature, upsertOverride, deleteGenerated, quoted } from "./edit.ts";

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
