// Map model: what a .zyxm file describes, ready to render. Built from the syntax tree.
// Engine code: no Obsidian, DOM or Pixi imports.
import type { Node, Stmt, ZyxmDoc } from "../format/ast.ts";
import type { ParentPart } from "../generate/parent-part.ts";
import { TYPES } from "../format/validator.ts";
import { labelAnchor } from "../geometry/polygon.ts";

/** `points`: a group of points, such as a stamp's symbols. */
export type GeomKind = "point" | "line" | "area" | "points" | "none";
export type Section = "layer" | "top" | "inherited" | "generated";

export interface Feature {
  /** Name in the file (`zyx` in `zyx is settlement(...)`), or `type@line` when unnamed. Generated: `generated.<id>`. */
  id: string;
  type: string;
  /** Text to show: name="..." for features, the quoted text for labels. Empty when the name is still to be generated. */
  label: string;
  section: Section;
  layer: string | null;
  kind: GeomKind;
  /** Flat x,y list in map units. Areas are closed implicitly. An area in parts: its largest part. */
  points: number[];
  /** An area in parts (ADR 0010, `|` between them in the file): every part, the largest first. */
  parts?: number[][];
  /** 1 (always shown) to 5 (only close up). */
  rank: number;
  minZoom?: number;
  note?: string;
  hidden: boolean;
  attrs: Record<string, string>; // unquoted values
  /** Width factor per point, for rivers that taper (1 = a normal river). */
  widths?: number[];
  /** `widths` are full widths in map units (a random world's rivers, issue #9), not factors of the style's river width. */
  mapWidths?: boolean;
  line: number;
  /** In a layer with locked=yes: shown and selectable, never changed on the map. */
  locked?: boolean;
  /**
   * The `edit` overrides that apply to this generated feature, by target name and at= text. Edits on the
   * map change these statements: after a regeneration an override's target name may no longer be the
   * feature's id (at= decides which feature it applies to, ADR 0006).
   */
  appliedEdits?: { name: string; at: string }[];
  /** Moved with its landmass's `shift=` (after generation): by how much its points were moved. */
  shift?: [number, number];
  /** The author's feature without points of its own: the generator placed it (G3). */
  filled?: boolean;
}

export interface Layer { name: string; hidden: boolean; locked: boolean; }
export interface SubmapLink { map: string; area: [number, number, number, number]; level?: string; line: number; }

/** Per-cell data from generation, for relief shading: land cell i is polys.slice(starts[i], starts[i + 1]) (flat x,y). */
export interface Terrain { starts: Int32Array; polys: Float32Array; height: Float32Array; /** Biome id per land cell (see engine/generate/biomes.ts). */ biome?: Uint8Array; /** Typical cell size, in map units. */ spacing: number; }

export interface MapModel {
  name: string; level: string; seed: number;
  /** `generation: locked` (ADR 0008): the generated part comes from the map's snapshot file. */
  locked?: boolean; lockedLine?: number;
  /** `generation: none` (ADR 0009): step 2, started empty; nothing is generated. */
  empty?: boolean;
  /** The `world:` section (ADR 0010): how a random world is generated, key to value as written. */
  world: Record<string, string>;
  /** `show:` in the frontmatter: the generated kinds drawn (states, towns…); undefined means the default list. */
  show?: string[];
  /** `style:` in the frontmatter, a built-in style's name; the plugin fills in the project's default when it is not set. */
  style?: string;
  width: number; height: number; scale?: string;
  parent?: string; area?: [number, number, number, number];
  intent: string[];
  layers: Layer[];
  /** In drawing order (file order); renderers sort by type. */
  features: Feature[];
  submaps: SubmapLink[];
  /** `generate type(...)` lines: what the generator should add ("generate the rest"). */
  generate: { type: string; attrs: Record<string, string>; line: number }[];
  /** Overrides of features that are not in the file (generated ones): applied after generation. */
  pendingOverrides: Stmt[];
  /** Set when the map has been generated. */
  terrain?: Terrain;
  /** Overrides whose generated target no longer exists (after generation). */
  orphanOverrides?: Stmt[];
  /** A region of a generated world (ADR 0011): what it takes from its parent, set by the plugin before generating. */
  parentPart?: ParentPart;
}

export function unquote(raw: string): string {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) return raw.slice(1, -1).replace(/\\(["\\])/g, "$1");
  return raw;
}
export const linkTarget = (raw: string) => /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(unquote(raw))?.[1].trim();
const rect = (raw: string): [number, number, number, number] | undefined => {
  const v = unquote(raw).trim().split(/\s+/).map(Number);
  return v.length === 4 && v.every(Number.isFinite) ? [v[0], v[1], v[2], v[3]] : undefined;
};

/** Default rank when the file gives none (zyxm-draft §11). */
export function defaultRank(type: string, kind?: string): number {
  if (type === "settlement") return ({ capital: 1, city: 2, port: 3, town: 3, fort: 4, village: 4, hamlet: 5, monastery: 4, caravanserai: 4, "trading-post": 4 } as Record<string, number>)[kind ?? ""] ?? 3;
  if (type === "landmass") return kind === "tiny" ? 3 : kind === "small" ? 2 : 1; // small islands: names only closer in
  if (type === "sea") return 1;
  if (type === "district") return 2;
  if (type === "state") return 1;
  if (type === "province") return 4;
  if (type === "culture" || type === "religion") return 2;
  if (type === "region") return kind === "empire" || kind === "kingdom" || kind === "realm" || kind === undefined ? 1 : 2;
  if (type === "border") return 3;
  if (type === "route") return 1; // a journey (O4) shows at every zoom, with its numbered stops
  if (type === "mountain-range" || type === "river" || type === "forest" || type === "stamp") return 3; // their lines and symbols always show; names from 3x
  if (type === "label") return 1;   // placed by hand: shown unless the author ranks it lower
  if (type === "marker") return 2;  // story markers matter to the author
  if (type === "road") return 3;
  return 4;
}

function geomOf(type: string, s: Stmt): { kind: GeomKind; points: number[]; parts?: number[][] } {
  const spec = TYPES[type];
  const a = (k: string) => s.attrs.find((x) => x.key === k)?.raw;
  const x = a("x"), y = a("y");
  if (x !== undefined && y !== undefined && Number.isFinite(+x) && Number.isFinite(+y)) return { kind: "point", points: [+x, +y] };
  let text = "";
  for (const c of s.children) if (c.kind === "stmt" && c.form === "coords") text += " " + c.text;
  const p = a("points"); if (p) text = unquote(p);
  const parts: number[][] = [[]];
  for (const tok of text.trim().split(/\s+/)) {
    if (tok === "|") { parts.push([]); continue; } // the next part of an area (ADR 0010)
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(tok); if (m) parts[parts.length - 1].push(+m[1], +m[2]);
  }
  const rings = parts.filter((p) => p.length);
  if (!rings.length || !spec) return { kind: "none", points: [] };
  if (spec.geom === 3 && rings.length > 1) { rings.sort((a, b) => b.length - a.length); return { kind: "area", points: rings[0], parts: rings }; }
  const pts = rings.flat();
  return { kind: spec.geom === 3 ? "area" : spec.geom === 2 ? "line" : spec.geom === 1 ? "points" : pts.length === 2 ? "point" : "line", points: pts };
}

/** Build the model. Tolerant: unknown or broken statements are skipped (the validator reports them). */
export function buildModel(doc: ZyxmDoc): MapModel {
  const fm = new Map<string, string>();
  for (const f of doc.front ?? []) if (f.kind === "entry") fm.set(f.key, f.value);
  const size = /^(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)$/.exec(fm.get("size") ?? "");
  const m: MapModel = {
    name: fm.get("name") ?? "Untitled", level: fm.get("level") ?? "world", seed: Number(fm.get("seed") ?? 0), style: fm.get("style")?.trim() || undefined,
    width: size ? +size[1] : 1000, height: size ? +size[2] : 1000, scale: fm.get("scale"),
    parent: fm.has("parent") ? linkTarget(fm.get("parent")!) : undefined,
    area: fm.has("area") ? rect(fm.get("area")!) : undefined,
    intent: [], layers: [], features: [], submaps: [], generate: [], pendingOverrides: [], world: {},
  };
  const lockEntry = doc.front?.find((f) => f.kind === "entry" && f.key === "generation");
  if (lockEntry && lockEntry.kind === "entry" && lockEntry.value.trim() === "locked") { m.locked = true; m.lockedLine = lockEntry.pos.line; }
  if (lockEntry && lockEntry.kind === "entry" && lockEntry.value.trim() === "none") m.empty = true;
  if (fm.has("show")) m.show = fm.get("show")!.split(",").map((x) => x.trim()).filter(Boolean);
  const byId = new Map<string, Feature>();
  const add = (s: Stmt, section: Section, layer: Layer | null, prefix: string) => {
    const type = s.type!; if (!TYPES[type] || type === "layer" || type === "submap") return;
    const attrs: Record<string, string> = {};
    for (const a of s.attrs) if (a.key) attrs[a.key] = unquote(a.raw);
    const g = geomOf(type, s);
    const positional = s.attrs.find((a) => !a.key);
    const f: Feature = {
      id: s.name ? prefix + s.name : `${type}@${s.pos.line}`,
      type, label: type === "label" ? (positional ? unquote(positional.raw) : "") : attrs.name ?? "",
      section, layer: layer?.name ?? null, kind: g.kind, points: g.points, ...(g.parts ? { parts: g.parts } : {}),
      rank: attrs.rank && /^\d$/.test(attrs.rank) ? +attrs.rank : defaultRank(type, type === "landmass" && !attrs.name ? attrs.size : attrs.kind), // islands named in the file stay rank 1
      minZoom: attrs["min-zoom"] !== undefined ? +attrs["min-zoom"] : undefined,
      note: attrs.note ? linkTarget(`${attrs.note}`) ?? undefined : undefined,
      hidden: attrs.display === "none" || !!layer?.hidden, attrs, line: s.pos.line, ...(layer?.locked ? { locked: true } : {}),
    };
    if (s.form === "generate") { m.generate.push({ type, attrs, line: s.pos.line }); return; } // made by the generator
    m.features.push(f); byId.set(f.id, f);
  };
  const walk = (nodes: Node[], section: Section, layer: Layer | null, prefix: string) => {
    for (const n of nodes) {
      if (n.kind !== "stmt") continue;
      if (n.form === "text" && section === "top") continue;
      if (n.form === "section" && n.type === "intent") { for (const c of n.children) if (c.kind === "stmt" && c.form === "text") m.intent.push(unquote(c.text!)); continue; }
      if (n.form === "section" && n.type === "overrides") continue; // applied below
      if (n.form === "section" && n.type === "world") { for (const c of n.children) if (c.kind === "stmt" && c.form === "entry") m.world[c.name!] = c.text!.trim(); continue; }
      if (n.type === "layer" && n.form === "feature") {
        const attrs = Object.fromEntries(n.attrs.map((a) => [a.key, unquote(a.raw)]));
        const l: Layer = { name: n.name ?? `layer@${n.pos.line}`, hidden: attrs.display === "none", locked: attrs.locked === "yes" };
        m.layers.push(l); walk(n.children, "layer", l, prefix); continue;
      }
      if (n.type === "generated" || n.type === "inherited") { walk(n.children, n.type, null, n.type + "."); continue; }
      if (n.type === "submap" && n.form === "feature") {
        const a = (k: string) => n.attrs.find((x) => x.key === k)?.raw;
        const map = a("map") ? linkTarget(a("map")!) : undefined, area = a("area") ? rect(a("area")!) : undefined;
        if (map && area) m.submaps.push({ map, area, level: a("level"), line: n.pos.line });
        continue;
      }
      if (n.form === "feature" || n.form === "generate") add(n, section, layer, prefix);
    }
  };
  walk(doc.body, "top", null, "");
  // overrides: edits and deletes of features in this file now; of generated features after generation
  for (const n of doc.body) {
    if (n.kind !== "stmt" || n.type !== "overrides") continue;
    for (const o of n.children) {
      if (o.kind !== "stmt" || !o.name || (o.form !== "edit" && o.form !== "delete")) continue;
      const f = byId.get(o.name);
      if (!f) { m.pendingOverrides.push(o); continue; }
      if (o.form === "delete") { m.features.splice(m.features.indexOf(f), 1); byId.delete(o.name); continue; }
      applyEdit(f, o);
    }
  }
  return m;
}

/** Apply an `edit name(...)` override to a feature: attributes, name, rank, visibility, note, points. */
export function applyEdit(f: Feature, o: Stmt) {
  for (const a of o.attrs) {
    if (!a.key || a.key === "at") continue;
    const v = unquote(a.raw); f.attrs[a.key] = v;
    if (a.key === "name" && f.type !== "label") f.label = v;
    if (a.key === "rank") f.rank = +v;
    if (a.key === "display") f.hidden = v === "none";
    if (a.key === "note") f.note = linkTarget(a.raw);
    // a new array: never change points that may be shared with a cached generation result
    if (a.key === "x" || a.key === "y") { if (f.kind === "point") { const p = f.points.slice(); p[a.key === "x" ? 0 : 1] = +v; f.points = p; } }
  }
  const g = geomOf(f.type, o); if (g.kind !== "none" && g.kind !== "point") { f.points = g.points; f.kind = g.kind; if (g.parts) f.parts = g.parts; else delete f.parts; }
}

/** Where a feature's label goes: a point inside an area, the middle of a line, or the point itself. */
export function labelPoint(f: Feature): [number, number] | null {
  const p = f.points; if (!p.length) return null;
  if (f.kind === "point") return [p[0], p[1]];
  if (f.kind === "line") { const i = Math.floor(p.length / 4) * 2; return [p[i], p[i + 1]]; }
  if (f.kind === "points") { let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / (p.length / 2), y / (p.length / 2)]; }
  return labelAnchor(p); // inside the shape, even for a crescent
}
