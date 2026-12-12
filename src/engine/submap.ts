// Sub-maps (ADR 0001, M4): a child map pinned to a rectangle of its parent. The child inherits the
// parent's full-detail outlines there: land, lakes, rivers and mountain ranges, clipped to the area and
// scaled to the child's units, in a read-only `inherited(...)` section with a hash of that content.
// Engine code: no Obsidian, no DOM.
import pc from "polygon-clipping";
import type { Feature, MapModel } from "./model/map.ts";
import { clipPolyline, toChild, type Rect } from "./geometry/clip.ts";
import { cacheKey } from "./generate/result.ts";
import { quoted, stmtLines } from "./format/edit.ts";
import { parse } from "./format/parser.ts";
import type { Stmt } from "./format/ast.ts";
import { linkTarget } from "./model/map.ts";

export type Area = [number, number, number, number]; // x, y, width, height in parent units
export type SubLevel = "region" | "city" | "district";

/** Feature types a child inherits: the coast (land and lakes), rivers and the elevation edges (ranges). */
export const INHERITED_TYPES = ["landmass", "sea", "river", "mountain-range"];
/** A child of a city or district also inherits its main outlines (PRD Z2): districts, walls, streets and buildings. */
export const INHERITED_TYPES_TOWN = [...INHERITED_TYPES, "district", "wall", "road", "building"];
const typesFor = (level?: string) => (level === "city" || level === "district" ? INHERITED_TYPES_TOWN : INHERITED_TYPES);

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
/** Points rounded as the file writes them, without repeats (clipping can leave a point twice): the hash then depends on the outline only. */
function distinct(p: number[], closed: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) { const x = r1(p[i]), y = r1(p[i + 1]); if (out.length && out[out.length - 2] === x && out[out.length - 1] === y) continue; out.push(x, y); }
  if (closed && out.length > 2 && out[0] === out[out.length - 2] && out[1] === out[out.length - 1]) out.splice(-2, 2);
  return out;
}

/** The child's id for a parent feature: `aurelan` stays, `generated.river.3` becomes `river_3`. */
const childId = (f: Feature) => f.id.replace(/^generated\./, "").replace(/^inherited\./, "").replace(/[.@-]/g, "_");

/**
 * The inherited statements for a child at `area` of the parent, scaled by `k`, in the order the parent
 * draws them. Each parent feature keeps its name; one cut in pieces by the area becomes `id`, `id_2`, ...
 */
export function inheritedStatements(parent: Pick<MapModel, "features"> & { level?: string }, area: Area, k: number, child?: string): string[] {
  const R: Rect = [area[0], area[1], area[0] + area[2], area[1] + area[3]];
  const box: [number, number][][] = [[[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]], [R[0], R[1]]]];
  const out: string[] = [];
  // a city of a generated world or region (ADR 0011) also takes the roads that come in and the towns there, hidden:
  // its gates face the roads, and its middle is the town
  const fromWorld = child === "city" && isGeneratedWorld(parent);
  const types = fromWorld && !typesFor(parent.level).includes("road") ? [...typesFor(parent.level), "road"] : typesFor(parent.level);
  for (const type of types) {
    for (const f of parent.features) {
      if (f.type !== type || f.points.length < 4) continue;
      if (f.hidden && !(fromWorld && type === "road")) continue; // roads come in even when the parent hides them
      if (type === "road" && f.attrs.kind === "sea-route") continue;
      let pieces: number[][] = [];
      if (f.kind === "area" && f.points.length >= 6) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < f.points.length; i += 2) { x0 = Math.min(x0, f.points[i]); x1 = Math.max(x1, f.points[i]); y0 = Math.min(y0, f.points[i + 1]); y1 = Math.max(y1, f.points[i + 1]); }
        if (x1 < R[0] || x0 > R[2] || y1 < R[1] || y0 > R[3]) continue;
        try { pieces = (pc.intersection([ring(f.points)], box) as [number, number][][][]).map((poly) => flat(poly[0])); } catch { continue; }
        // slivers that clipping leaves along the edge (under 0.1 % of the area) are noise, not outlines
        const minArea = area[2] * area[3] * 0.001;
        pieces = pieces.filter((p) => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(s / 2) >= minArea; });
      } else if (f.kind === "line") pieces = clipPolyline(f.points, R);
      else continue;
      const id = childId(f);
      pieces.filter((p) => p.length >= (f.kind === "area" ? 6 : 4)).forEach((p, i) => {
        const attrs: string[] = [];
        if (f.label) attrs.push(`name=${quoted(f.label)}`);
        if (f.attrs.kind && type !== "landmass") attrs.push(`kind=${f.attrs.kind}`);
        if (f.attrs.width && type === "river") attrs.push(`width=${f.attrs.width}`);
        out.push(`  ${i ? `${id}_${i + 1}` : id} is ${type}(${attrs.join(", ")}):`, ...coordLines(distinct(toChild(p, R, k), f.kind === "area"), "    "));
      });
    }
  }
  if (fromWorld) for (const f of parent.features) {
    if (f.type !== "settlement" || f.kind !== "point" || f.points.length < 2) continue;
    const [x, y] = f.points; if (x < R[0] || x > R[2] || y < R[1] || y > R[3]) continue;
    const attrs: string[] = []; if (f.label) attrs.push(`name=${quoted(f.label)}`);
    if (f.attrs.kind) attrs.push(`kind=${f.attrs.kind}`);
    attrs.push(`x=${r1((x - R[0]) * k)}`, `y=${r1((y - R[1]) * k)}`);
    for (const a of TOWN_FACTS) if (f.attrs[a]) attrs.push(`${a}=${f.attrs[a]}`);
    attrs.push("display=none");
    out.push(`  ${childId(f)} is settlement(${attrs.join(", ")})`);
  }
  return out;
}

/** Where the parent's roads cross the edge of an area: the ways into a city there (parent units). */
export function roadEnds(parent: Pick<MapModel, "features">, area: Area): [number, number][] {
  const R: Rect = [area[0], area[1], area[0] + area[2], area[1] + area[3]]; const eps = Math.max(area[2], area[3]) * 1e-3;
  const out: [number, number][] = [];
  const onEdge = (x: number, y: number) => Math.min(Math.abs(x - R[0]), Math.abs(x - R[2]), Math.abs(y - R[1]), Math.abs(y - R[3])) < eps;
  for (const f of parent.features) {
    if (f.type !== "road" || f.kind !== "line" || f.attrs.kind === "sea-route") continue;
    for (const p of clipPolyline(f.points, R)) for (const [x, y] of [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]]) {
      if (onEdge(x, y) && !out.some(([a, b]) => Math.hypot(a - x, b - y) < area[2] * 0.08)) out.push([x, y]);
    }
  }
  return out;
}

/** What a town of a generated world says about itself (ADR 0010), copied into a city map made there */
const TOWN_FACTS = ["population", "port", "walls", "citadel", "temple", "plaza", "shanty"];

/** Whether a map shown is a generated world, or a region of one (ADR 0011): it has generated states */
export const isGeneratedWorld = (m: Pick<MapModel, "features">) => m.features.some((f) => f.type === "state" && f.section === "generated");

/** The town a city map of this area is about: the most important one in it, nearest the middle on a tie. */
export function townIn(parent: Pick<MapModel, "features">, area: Area): Feature | null {
  const order = ["capital", "city", "port", "town", "fort", "monastery", "caravanserai", "trading-post", "village", "hamlet"];
  const cx = area[0] + area[2] / 2, cy = area[1] + area[3] / 2;
  let best: Feature | null = null, bs = -Infinity;
  for (const f of parent.features) {
    if (f.type !== "settlement" || f.kind !== "point" || f.points.length < 2) continue;
    const [x, y] = f.points; if (x < area[0] || x > area[0] + area[2] || y < area[1] || y > area[1] + area[3]) continue;
    const rank = order.indexOf(f.attrs.kind ?? "town");
    const score = -(rank < 0 ? 5 : rank) * 1e9 + Number(f.attrs.population ?? 0) - Math.hypot(x - cx, y - cy) / Math.max(area[2], area[3]);
    if (score > bs) { bs = score; best = f; }
  }
  return best;
}

/** The hash of inherited content, stored as `parent-hash`: it changes when the parent changes there. */
export const inheritedHash = (statements: string[]) => cacheKey(statements.join("\n"), "inherited 1");

const fmtArea = (a: Area) => a.map((v) => r1(v)).join(" ");

export interface NewSubmap {
  name: string; level: SubLevel;
  /** A region of a generated world (ADR 0011): drawn from the parent when generated, so no outlines are copied. */
  fromWorld?: boolean;
  /** Link from the child to its parent, and from the parent to the child (ADR 0007: project-relative). */
  parentLink: string; childLink: string;
  seed: number;
}

/** The text of a new child map. */
export function newSubmapText(parent: Pick<MapModel, "features" | "scale" | "name" | "level">, areaIn: Area, o: NewSubmap): string {
  // the area as it is written (to 0.1 unit): every later check clips with it, so the outlines must too
  const area = areaIn.map(r1) as Area;
  const k = scaleFor(area);
  const scale = childScaleText(parent.scale, k);
  const head = [
    "---", "zyxm: 0.1", `name: ${o.name}`, `level: ${o.level}`, `seed: ${o.seed}`,
    `size: ${r1(area[2] * k)} x ${r1(area[3] * k)}  # map units`, ...(scale ? [`scale: ${scale}`] : []),
    `parent: [[${o.parentLink}]]`, `area: "${fmtArea(area)}"`, "---", "",
  ];
  if (o.fromWorld && o.level === "region") return [
    ...head,
    `# A region of ${parent.name}, drawn from it at finer detail: its coast, lakes, rivers, towns, roads and borders come`,
    `# from ${parent.name}, with the same names. New details (a new seed) changes only the bends of the coast, the forests`,
    "# and the hills. When you like it, lock it and start editing.",
    "intent:", '  "Describe this region here, one sentence per line."', "",
  ].join("\n");
  const statements = inheritedStatements(parent, area, k, o.level);
  const town = o.level === "city" && isGeneratedWorld(parent) ? townIn(parent, area) : null;
  const gates = town ? roadEnds(parent, area).length : 0;
  const lines = [
    ...head,
    `# A sub-map of ${parent.name}. The outlines below come from it: clipped to the area and scaled by ${k}.`,
    "# They are read-only here; change them on the parent map, then refresh them here.",
    `inherited(from=[[${o.parentLink}]], area="${fmtArea(area)}", scale=${k}, parent-hash="${inheritedHash(statements)}"):`,
    ...(statements.length ? statements : ["  # nothing from the parent in this area: open sea, or land with no outline here"]),
    "",
    ...(town ? cityStarter(town, parent, gates, parent.name) : STARTER[o.level]),
  ];
  return lines.join("\n");
}

/**
 * What a city map of a generated world's town starts with (ADR 0011): its description as the intent, districts for
 * its size, a district for each thing it has (harbour, citadel, temple, plaza, shanty town), and a wall only if it
 * has one, with a gate for each road that comes in.
 */
function cityStarter(town: Feature, parent: Pick<MapModel, "features">, roads: number, parentName: string): string[] {
  const a = town.attrs; const pop = Number(a.population ?? 0);
  const state = a.state ? parent.features.find((f) => f.id === a.state) : undefined;
  const what = a.kind === "capital" ? "the capital" : `a ${a.kind ?? "town"}`;
  const of = state ? (state.attrs["full-name"] ? ` of the ${state.attrs["full-name"]}` : ` of ${state.label}`) : "";
  const about = pop >= 100 ? Math.round(pop / 10 ** (String(Math.round(pop)).length - 2)) * 10 ** (String(Math.round(pop)).length - 2) : pop; // two figures
  const facts = [pop ? `about ${about.toLocaleString("en")} people` : "", a.port === "yes" ? "a port" : "", a.walls === "yes" ? "walled" : "", a.citadel === "yes" ? "with a citadel" : ""].filter(Boolean);
  const intent = `${town.label || "This town"}, ${what}${of}${facts.length ? ": " + facts.join(", ") : ""}.`;
  const count = pop < 1000 ? 3 : pop < 5000 ? 4 : pop < 20000 ? 6 : 8;
  const streets = pop < 1000 ? 30 : pop < 5000 ? 50 : pop < 20000 ? 80 : 120;
  const named = [
    a.port === "yes" ? '  docks is district(kind=harbour, hint="harbour, at the coast")' : "",
    a.citadel === "yes" ? '  citadel is district(kind=castle, hint="centre")' : "",
    a.temple === "yes" ? '  temple_quarter is district(kind=temple, hint="centre")' : "",
    a.plaza === "yes" ? '  market is district(kind=market, hint="centre")' : "",
    a.shanty === "yes" ? '  shanty_town is district(kind=slums, hint="edge, outside the wall")' : "",
  ].filter(Boolean);
  return [
    `# ${town.label || "The town"} as ${parentName} knows it: what it has is in its line above (hidden on this map) and in the districts below.`,
    "# Change them and save, or press New city for another layout.",
    "intent:", `  ${quoted(intent)}`, "",
    "districts is layer():", `  generate district(count=${count})`, ...named, "",
    "streets is layer():", ...(a.walls === "yes" ? [`  wall is wall(gates=${Math.max(1, Math.min(8, roads || 4))})`] : []), `  generate road(kind=street, count=${streets})`, "",
  ];
}

/** What a new child map starts with: an intent to fill in, and what to generate (city maps generate districts, a wall and streets). */
const STARTER: Record<SubLevel, string[]> = {
  region: ["# Describe this region in the intent lines and save: whatever you do not draw is generated inside the land above.", "intent:", '  "Describe this region here, one sentence per line."', ""],
  city: [
    "# Describe the city, name districts with a hint (north bank, river mouth, centre…) and save: the rest is generated.", "intent:", '  "Describe this city here, one sentence per line."', "",
    "districts is layer():", "  generate district(count=5)", "",
    "streets is layer():", "  wall is wall(gates=4)", "  generate road(kind=street, count=60)", "",
  ],
  district: ["# A district map is drawn by hand on top of the city's outlines above.", "intent:", '  "Describe this district here, one sentence per line."', ""],
};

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

/** A map's level, from its frontmatter */
const levelOf = (text: string) => /^level:\s*([a-z]+)/m.exec(text.split(/^---\s*$/m)[1] ?? "")?.[1];

/** What a child's `inherited(...)` section says: where it comes from, and the hash of what it holds. */
export interface InheritedInfo { from: string; area: Area; scale: number; hash: string | null; line: number; /** No section yet: from the frontmatter's parent: and area:. */ missing?: boolean }

export function inheritedInfo(text: string): InheritedInfo | null {
  const doc = parse(text).doc;
  const s = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "inherited");
  if (!s) { // a child written by hand: parent: and area: in the frontmatter, the section still to come
    const fm = new Map<string, { value: string; line: number }>(); for (const f of doc.front ?? []) if (f.kind === "entry") fm.set(f.key, { value: f.value, line: f.pos.line });
    const from = linkTarget(fm.get("parent")?.value ?? ""); const area = (fm.get("area")?.value ?? "").replace(/^"|"$/g, "").trim().split(/[\s,]+/).map(Number);
    if (!from || area.length !== 4 || area.some((v) => !Number.isFinite(v)) || area[2] <= 0) return null;
    return { from, area: area as Area, scale: NaN, hash: null, line: fm.get("parent")!.line, missing: true };
  }
  const a = (k: string) => s.attrs.find((x) => x.key === k)?.raw.replace(/^"|"$/g, "");
  const from = linkTarget(s.attrs.find((x) => x.key === "from")?.raw ?? ""); const area = (a("area") ?? "").split(/\s+/).map(Number);
  if (!from || area.length !== 4 || area.some((v) => !Number.isFinite(v))) return null;
  const scale = Number(a("scale"));
  return { from, area: area as Area, scale: Number.isFinite(scale) && scale > 0 ? scale : NaN, hash: a("parent-hash") ?? null, line: s.pos.line };
}

/** The statements inside a child's inherited section, as written. */
function currentStatements(childText: string): string[] {
  const s = parse(childText).doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "inherited"); if (!s) return [];
  const [a, b] = stmtLines(childText, s);
  return childText.split("\n").slice(a, b).filter((l) => l.trim() && !l.trim().startsWith("#"));
}

/**
 * The same outlines, give or take rounding: the same statements, and points within 0.2 child units
 * once repeats are dropped. Clipping can put a point that falls on a rounding boundary (x.x5) either
 * side of it, so an exact comparison would now and then call an unchanged parent changed.
 */
export function sameOutlines(a: string[], b: string[]): boolean {
  const read = (ls: string[]) => {
    const out: { head: string; pts: number[] }[] = [];
    for (const l of ls) {
      if (!l.startsWith("    ")) { out.push({ head: l.trim(), pts: [] }); continue; }
      if (!out.length) continue; const p = out[out.length - 1].pts;
      for (const t of l.trim().split(/\s+/)) { const [x, y] = t.split(",").map(Number); if (p.length && Math.hypot(p[p.length - 2] - x, p[p.length - 1] - y) < 0.2) continue; p.push(x, y); }
    }
    return out;
  };
  const A = read(a), B = read(b);
  if (A.length !== B.length) return false;
  return A.every((f, i) => f.head === B[i].head && f.pts.length === B[i].pts.length && f.pts.every((v, j) => Math.abs(v - B[i].pts[j]) <= 0.2));
}

/** A first inherited section for a child written by hand: after its intent (or its frontmatter), before its own layers. */
function insertInherited(childText: string, parent: Pick<MapModel, "features" | "level" | "name">, info: InheritedInfo, childWidth: number): string {
  const k = Math.round((childWidth / info.area[2]) * 1000) / 1000;
  const statements = inheritedStatements(parent, info.area, k, levelOf(childText));
  const block = [
    `# Copied from ${parent.name}: clipped to the area and scaled by ${k}. Read-only here; change them on the parent map.`,
    `inherited(from=[[${info.from}]], area="${fmtArea(info.area)}", scale=${k}, parent-hash="${inheritedHash(statements)}"):`,
    ...(statements.length ? statements : ["  # nothing from the parent in this area: open sea, or land with no outline here"]),
  ];
  const ls = childText.split("\n"); const doc = parse(childText).doc;
  const intent = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "intent");
  let at: number; // index of the line to insert before
  if (intent) at = stmtLines(childText, intent)[1];
  else { let fmEnd = -1, seen = 0; for (let i = 0; i < ls.length; i++) if (ls[i].trim() === "---" && ++seen === 2) { fmEnd = i; break; } at = fmEnd + 1; }
  const before = at > 0 && ls[at - 1].trim() !== "" ? [""] : [], after = at < ls.length && ls[at].trim() !== "" ? [""] : [];
  return [...ls.slice(0, at), ...before, ...block, ...after, ...ls.slice(at)].join("\n");
}

/** Whether a child's inherited outlines match its parent now: true, false, or null when it cannot tell. */
export function inheritedUpToDate(childText: string, parent: Pick<MapModel, "features" | "level">, childWidth: number): boolean | null {
  const info = inheritedInfo(childText); if (!info) return null;
  if (info.missing) return false;
  const k = Number.isFinite(info.scale) ? info.scale : childWidth / info.area[2];
  const now = inheritedStatements(parent, info.area, k, levelOf(childText));
  if (info.hash === inheritedHash(now)) return true;
  return info.hash !== null && sameOutlines(currentStatements(childText), now);
}

/**
 * Replace a child's inherited section with the parent's outlines as they are now (ADR 0001): only that
 * section changes, with its new `parent-hash`; the child's own layers, overrides and comments stay.
 */
export function refreshInherited(childText: string, parent: Pick<MapModel, "features" | "level" | "name">, childWidth: number): { text: string; changed: boolean } | null {
  const info = inheritedInfo(childText); if (!info) return null;
  if (info.missing) return { text: insertInherited(childText, parent, info, childWidth), changed: true };
  const s = parse(childText).doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "inherited")!;
  const k = Number.isFinite(info.scale) ? info.scale : childWidth / info.area[2];
  const statements = inheritedStatements(parent, info.area, k, levelOf(childText)); const hash = inheritedHash(statements);
  const [a, b] = stmtLines(childText, s);
  const head = `inherited(from=[[${s.attrs.find((x) => x.key === "from")!.raw.replace(/^\[\[|\]\]$/g, "")}]], area="${fmtArea(info.area)}", scale=${k}, parent-hash="${hash}"):`;
  const ls = childText.split("\n");
  // keep the section's own trailing blank lines and comments outside it as they are
  const block = [head, ...(statements.length ? statements : ["  # nothing from the parent in this area: open sea, or land with no outline here"])];
  const old = ls.slice(a - 1, b);
  const next = [...ls.slice(0, a - 1), ...block, ...ls.slice(b)].join("\n");
  const same = old.join("\n") === block.join("\n") || (info.hash !== null && sameOutlines(currentStatements(childText), statements));
  return same ? { text: childText, changed: false } : { text: next, changed: true };
}
