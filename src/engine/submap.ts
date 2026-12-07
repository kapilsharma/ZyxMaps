// Sub-maps (ADR 0001, M4): a child map pinned to a rectangle of its parent. The child inherits the
// parent's full-detail outlines there: land, lakes, rivers and mountain ranges, clipped to the area and
// scaled to the child's units, in a read-only `inherited(...)` section with a hash of that content.
// Engine code: no Obsidian, no DOM.
import pc from "polygon-clipping";
import type { Feature, MapModel } from "./model/map.ts";
import { clipPolyline, toChild, type Rect } from "./geometry/clip.ts";
import { cacheKey } from "./generate/result.ts";
import { quoted } from "./format/edit.ts";

export type Area = [number, number, number, number]; // x, y, width, height in parent units
export type SubLevel = "region" | "city" | "district";

/** Feature types a child inherits: the coast (land and lakes), rivers and the elevation edges (ranges). */
export const INHERITED_TYPES = ["landmass", "sea", "river", "mountain-range"];

/** The level one step down. */
export function childLevel(parentLevel: string, areaWidth: number, parentWidth: number): SubLevel {
  if (parentLevel === "world") return areaWidth / parentWidth > 0.05 ? "region" : "city";
  if (parentLevel === "region") return "city";
  return "district";
}

const NICE = [1, 2, 2.5, 4, 5, 8, 10, 16, 20, 25, 32, 40, 50, 64, 80, 100, 128, 160, 200, 250, 320, 400, 500];
/** How many child units one parent unit becomes: the child's longer side about 2560 units, a round number. */
export function scaleFor(area: Area): number {
  const want = 2560 / Math.max(area[2], area[3]);
  let best = NICE[0]; for (const k of NICE) if (Math.abs(Math.log(k / want)) < Math.abs(Math.log(best / want))) best = k;
  return best;
}

/** `1 unit = 10 km` on the parent, scale 40: `1 unit = 0.25 km`. */
export function childScaleText(parentScale: string | undefined, k: number): string | undefined {
  const m = /^\s*1 unit = ([\d.]+)\s*(km|m)\s*$/.exec(parentScale ?? ""); if (!m) return undefined;
  let v = +m[1] / k; let unit = m[2];
  if (unit === "km" && v < 1) { v *= 1000; unit = "m"; }
  return `1 unit = ${Number(v.toPrecision(4))} ${unit}`;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
function coordLines(p: number[], indent: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < p.length; i += 16) { const seg: string[] = []; for (let k = i; k < Math.min(p.length, i + 16); k += 2) seg.push(r1(p[k]) + "," + r1(p[k + 1])); out.push(indent + seg.join(" ")); }
  return out;
}
const ring = (p: number[]): [number, number][] => { const r: [number, number][] = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); r.push(r[0]); return r; };
const flat = (r: [number, number][]) => { const out: number[] = []; for (let i = 0; i < r.length - 1; i++) out.push(r[i][0], r[i][1]); return out; };
/** The child's id for a parent feature: `aurelan` stays, `generated.river.3` becomes `river_3`. */
const childId = (f: Feature) => f.id.replace(/^generated\./, "").replace(/^inherited\./, "").replace(/[.@-]/g, "_");

/**
 * The inherited statements for a child at `area` of the parent, scaled by `k`, in the order the parent
 * draws them. Each parent feature keeps its name; one cut in pieces by the area becomes `id`, `id_2`, ...
 */
export function inheritedStatements(parent: Pick<MapModel, "features">, area: Area, k: number): string[] {
  const R: Rect = [area[0], area[1], area[0] + area[2], area[1] + area[3]];
  const box: [number, number][][] = [[[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]], [R[0], R[1]]]];
  const out: string[] = [];
  for (const type of INHERITED_TYPES) {
    for (const f of parent.features) {
      if (f.type !== type || f.hidden || f.points.length < 4) continue;
      let pieces: number[][] = [];
      if (f.kind === "area" && f.points.length >= 6) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < f.points.length; i += 2) { x0 = Math.min(x0, f.points[i]); x1 = Math.max(x1, f.points[i]); y0 = Math.min(y0, f.points[i + 1]); y1 = Math.max(y1, f.points[i + 1]); }
        if (x1 < R[0] || x0 > R[2] || y1 < R[1] || y0 > R[3]) continue;
        try { pieces = (pc.intersection([ring(f.points)], box) as [number, number][][][]).map((poly) => flat(poly[0])); } catch { continue; }
      } else if (f.kind === "line") pieces = clipPolyline(f.points, R);
      else continue;
      const id = childId(f);
      pieces.filter((p) => p.length >= (f.kind === "area" ? 6 : 4)).forEach((p, i) => {
        const attrs: string[] = [];
        if (f.label) attrs.push(`name=${quoted(f.label)}`);
        if (f.attrs.kind && type !== "landmass") attrs.push(`kind=${f.attrs.kind}`);
        if (f.attrs.width && type === "river") attrs.push(`width=${f.attrs.width}`);
        out.push(`  ${i ? `${id}_${i + 1}` : id} is ${type}(${attrs.join(", ")}):`, ...coordLines(toChild(p, R, k), "    "));
      });
    }
  }
  return out;
}

/** The hash of inherited content, stored as `parent-hash`: it changes when the parent changes there. */
export const inheritedHash = (statements: string[]) => cacheKey(statements.join("\n"), "inherited 1");

const fmtArea = (a: Area) => a.map((v) => r1(v)).join(" ");

export interface NewSubmap {
  name: string; level: SubLevel;
  /** Link from the child to its parent, and from the parent to the child (ADR 0007: project-relative). */
  parentLink: string; childLink: string;
  seed: number;
}

/** The text of a new child map. */
export function newSubmapText(parent: Pick<MapModel, "features" | "scale" | "name">, area: Area, o: NewSubmap): string {
  const k = scaleFor(area);
  const statements = inheritedStatements(parent, area, k);
  const scale = childScaleText(parent.scale, k);
  const lines = [
    "---", "zyxm: 0.1", `name: ${o.name}`, `level: ${o.level}`, `seed: ${o.seed}`,
    `size: ${r1(area[2] * k)} x ${r1(area[3] * k)}  # map units`, ...(scale ? [`scale: ${scale}`] : []),
    `parent: [[${o.parentLink}]]`, `area: "${fmtArea(area)}"`, "---", "",
    `# A sub-map of ${parent.name}. The outlines below come from it: clipped to the area and scaled by ${k}.`,
    "# They are read-only here; change them on the parent map, then refresh them here.",
    `inherited(from=[[${o.parentLink}]], area="${fmtArea(area)}", scale=${k}, parent-hash="${inheritedHash(statements)}"):`,
    ...(statements.length ? statements : ["  # nothing from the parent in this area: open sea, or land with no outline here"]),
    "",
  ];
  return lines.join("\n");
}

/** The parent's `submap(...)` line for a new child, added at the end of the top level (before `overrides:`). */
export function addSubmapLine(parentText: string, childLink: string, area: Area, level: SubLevel): string {
  const line = `submap(map=[[${childLink}]], area="${fmtArea(area)}", level=${level})`;
  const ls = parentText.split("\n");
  const ov = ls.findIndex((l) => /^overrides:\s*(#.*)?$/.test(l));
  if (ov >= 0) { let at = ov; while (at > 0 && ls[at - 1].trim() === "") at--; ls.splice(at, 0, "", line); return ls.join("\n"); }
  while (ls.length && ls[ls.length - 1] === "") ls.pop();
  // after the last submap line if there is one, so they stay together
  const last = ls.map((l, i) => (l.startsWith("submap(") ? i : -1)).filter((i) => i >= 0).pop();
  if (last !== undefined) { ls.splice(last + 1, 0, line); return ls.join("\n") + "\n"; }
  return [...ls, "", line, ""].join("\n");
}

/** A file name for a map: `Zoey's Harbour` → `zoeys-harbour`. */
export function slug(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "map";
}

/** The folder of the project a child of this level goes into. */
export const LEVEL_FOLDER: Record<SubLevel, string> = { region: "regions", city: "cities", district: "districts" };
