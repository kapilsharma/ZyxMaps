// .zyxm draft 0.1 validator. Every problem has a stable code, a position and a message that says
// what to write instead, so an AI agent can fix its own output.
import { STYLE_NAMES } from "../style.ts";
import { LEVELS, type FrontEntry, type Node, type Problem, type Stmt, type ZyxmDoc } from "./ast.ts";
import { parse } from "./parser.ts";
import { SYMBOLS, SYMBOL_NAMES } from "../stamps.ts";

export const FORMAT_VERSION = "0.1";

type VT =
  | { t: "enum"; values: string[] } | { t: "number"; min?: number; max?: number } | { t: "int"; min?: number; max?: number }
  | { t: "string" } | { t: "word" } | { t: "link" } | { t: "ref" } | { t: "bool" } | { t: "rect" } | { t: "points" };

const REGIONS = ["north", "south", "east", "west", "center", "northeast", "northwest", "southeast", "southwest", "equator", "far-north", "far-south"];
const SIZES = ["tiny", "small", "medium", "large", "huge"];
const S: VT = { t: "string" }, L: VT = { t: "link" }, R: VT = { t: "ref" }, N: VT = { t: "number" }, B: VT = { t: "bool" };
const E = (...values: string[]): VT => ({ t: "enum", values });

/** Settlement kinds: the generator's town groups (ADR 0010) and port, kept for older files */
export const SETTLEMENT_KINDS = ["capital", "city", "town", "village", "hamlet", "fort", "port", "monastery", "caravanserai", "trading-post"];
/** Marker icons for markers drawn by hand */
export const MARKER_ICONS = ["pin", "star", "flag", "skull", "chest", "camp", "ruin", "tower"];
/** Marker kinds: Azgaar's marker types (ADR 0010), each drawn with its own symbol */
export const MARKER_KINDS = ["volcano", "hot-spring", "water-source", "bridge", "inn", "lighthouse", "waterfall", "battlefield", "dungeon", "lake-monster", "sea-monster", "hill-monster", "sacred-mountain", "sacred-forest", "sacred-pinery", "sacred-palm-grove", "brigands", "pirates", "statue", "ruins", "library", "circus", "joust", "fair", "canoe", "migration", "dance", "mirage", "cave", "portal", "rift", "disturbed-burial", "necropolis", "encounter"];
/** What `show:` can list, and the generated types each stands for (ADR 0010) */
export const SHOW_KINDS: Record<string, string> = { states: "state", provinces: "province", cultures: "culture", religions: "religion", towns: "settlement", roads: "road", rivers: "river", lakes: "lake", markers: "marker", relief: "stamp" };
/** Shown when the map has no `show:` line */
export const SHOW_DEFAULT = ["states", "towns", "roads", "rivers", "lakes", "markers", "relief"];
/** The world types (Azgaar's heightmap templates), as the `world:` section writes them */
export const WORLD_TYPES = ["volcano", "high-island", "low-island", "continents", "archipelago", "atoll", "mediterranean", "peninsula", "pangea", "isthmus", "shattered", "taklamakan", "old-world", "fractious"];
export const CULTURE_SETS = ["all-world", "european", "oriental", "english", "antique", "high-fantasy", "dark-fantasy", "random-names"];
type WorldKey = { values?: string[]; min?: number; max?: number; auto?: boolean; triple?: [number, number][]; doc: string };
/** The keys of the `world:` section (ADR 0010); every one may also be `random` */
export const WORLD_KEYS: Record<string, WorldKey> = {
  type: { values: WORLD_TYPES, doc: "the kind of world" },
  "culture-set": { values: CULTURE_SETS, doc: "where the cultures and their name lists come from" },
  cultures: { min: 1, max: 30, doc: "how many cultures" },
  states: { min: 0, max: 30, doc: "how many states" },
  provinces: { min: 0, max: 100, doc: "the share of towns that head a province, in %" },
  towns: { min: 0, max: 5000, auto: true, doc: "how many towns, or auto" },
  religions: { min: 0, max: 10, doc: "organized religions and cults" },
  "size-variety": { min: 0, max: 10, doc: "how unequal cultures and states are in size" },
  growth: { min: 0.1, max: 2, doc: "how far cultures and states spread" },
  temperature: { triple: [[-50, 50], [-50, 50], [-50, 50]], doc: "\"equator, north pole, south pole\" in °C" },
  rain: { min: 0, max: 500, doc: "rain, as a % of normal" },
  globe: { triple: [[1, 100], [0, 100], [0, 100]], doc: "\"size, latitude, longitude\" in %: how much of the planet the map shows and where" },
};

const COMMON: Record<string, VT> = { name: S, note: L, hint: S, rank: { t: "int", min: 1, max: 5 }, "min-zoom": { t: "number", min: 0 }, tags: S, display: E("none", "inline"), points: { t: "points" }, color: S };
const AREA = 3, LINE = 2, MULTI = 1, POINT = 0;
interface TypeSpec { attrs: Record<string, VT>; geom: number | null; levels?: string[]; doc: string; }
export const TYPES: Record<string, TypeSpec> = {
  landmass: { attrs: { size: E(...SIZES), shape: E("round", "long", "crescent", "ragged", "archipelago", "peninsula", "island"), region: E(...REGIONS), shift: { t: "points" } }, geom: AREA, doc: "a continent or island" },
  sea: { attrs: { kind: E("ocean", "sea", "bay", "gulf", "strait", "lake"), size: E(...SIZES), region: E(...REGIONS) }, geom: AREA, doc: "open water or a lake" },
  river: { attrs: { from: R, to: R, width: { t: "number", min: 0 }, region: E(...REGIONS) }, geom: LINE, doc: "a river, drawn from source to mouth" },
  "mountain-range": { attrs: { on: R, height: E("low", "medium", "high", "towering"), region: E(...REGIONS) }, geom: LINE, doc: "a mountain range along a line" },
  forest: { attrs: { on: R, kind: E("broadleaf", "conifer", "jungle", "mixed", "dead"), size: E(...SIZES), region: E(...REGIONS) }, geom: AREA, doc: "a forest area" },
  settlement: {
    attrs: { kind: E(...SETTLEMENT_KINDS), x: N, y: N, on: R, near: R, place: E("river-bank", "river-mouth", "coast", "valley", "hill", "crossroads", "island", "plain", "pass", "lake-shore"), region: E(...REGIONS), population: { t: "int", min: 0 }, culture: S, submap: L, port: B, state: R, religion: R, walls: B, citadel: B, temple: B, shanty: B, plaza: B },
    geom: POINT, doc: "a city, town or village",
  },
  road: { attrs: { from: R, to: R, kind: E("highway", "road", "trail", "path", "sea-route", "street", "alley") }, geom: LINE, doc: "a road, path, street or sea route" },
  label: { attrs: { x: N, y: N, along: R, for: R, size: { t: "number", min: 1 } }, geom: null, doc: "a text label; the text comes first: label(\"Inner Sea\", x=10, y=20)" },
  marker: { attrs: { x: N, y: N, icon: E(...MARKER_ICONS), kind: E(...MARKER_KINDS), text: S }, geom: POINT, doc: "a point of interest" },
  district: { attrs: { kind: E("market", "harbour", "noble", "slums", "temple", "craft", "residential", "castle", "farmland"), on: R }, geom: AREA, levels: ["city", "district"], doc: "a city district" },
  wall: { attrs: { gates: { t: "int", min: 0 } }, geom: LINE, levels: ["city", "district"], doc: "a city wall" },
  building: { attrs: { kind: E("house", "inn", "temple", "shop", "tower", "palace", "warehouse"), x: N, y: N }, geom: AREA, levels: ["city", "district"], doc: "a single building" },
  state: { attrs: { form: E("Monarchy", "Republic", "Union", "Theocracy", "Anarchy"), "form-name": S, "full-name": S, capital: R, culture: R, religion: R }, geom: AREA, doc: "a state, such as a kingdom or a republic, made by the generator or drawn; its area may have several parts, separated by |" },
  province: { attrs: { state: R, "form-name": S, "full-name": S, capital: R }, geom: AREA, doc: "a province of a state; its area may have several parts, separated by |" },
  culture: { attrs: { language: { t: "word" }, kind: E("generic", "naval", "highland", "river", "lake", "nomadic", "hunting") }, geom: AREA, doc: "the land of a people and the name list they speak; its area may have several parts, separated by |" },
  religion: { attrs: { kind: E("folk", "organized", "cult", "heresy"), form: S, deity: S, origin: R }, geom: AREA, doc: "where a religion is followed; its area may have several parts, separated by |" },
  region: { attrs: { kind: E("empire", "kingdom", "realm", "duchy", "province", "county", "territory", "wilds"), on: R }, geom: AREA, doc: "a named region such as a kingdom or province; color=\"#rrggbb\" sets its tint" },
  border: { attrs: { kind: E("national", "regional", "disputed") }, geom: LINE, doc: "a border line" },
  stamp: { attrs: { symbol: { t: "word" }, set: { t: "word" }, size: { t: "number", min: 0 } }, geom: MULTI, doc: "map symbols at one or more points: stamp(symbol=mountain, size=24) with a block of points; set= names a folder of SVG symbols under stamps/" },
  route: { attrs: { who: S, part: { t: "int", min: 1 } }, geom: LINE, doc: "a journey; its stops are marker or settlement names in `stops`" },
  submap: { attrs: { map: L, area: { t: "rect" }, level: E(...LEVELS) }, geom: null, doc: "a linked child map: submap(map=[[City]], area=\"x y w h\")" },
  layer: { attrs: { locked: B, display: E("none", "inline") }, geom: null, doc: "a group of features: terrain is layer():" },
};
TYPES.route.attrs.stops = S;
const SECTIONS: Record<string, { attrs: Record<string, VT>; doc: string }> = {
  intent: { attrs: {}, doc: "written instructions for the generator, one quoted line each" },
  overrides: { attrs: {}, doc: "hand edits to generated or inherited features: edit name(...) and delete name" },
  generated: { attrs: { seed: { t: "int" }, by: S }, doc: "content made by the generator; regenerated from the seed" },
  world: { attrs: {}, doc: "how a random world is generated: one `key: value` line each (type, culture-set, cultures, states, provinces, towns, religions…)" },
  inherited: { attrs: { from: L, area: { t: "rect" }, scale: N, "parent-hash": S }, doc: "outlines copied from the parent map; read-only" },
};
const FRONT: Record<string, { req?: boolean; vt: VT }> = {
  zyxm: { req: true, vt: S }, name: { req: true, vt: S }, level: { req: true, vt: E(...LEVELS) }, seed: { req: true, vt: { t: "int" } },
  size: { req: true, vt: S }, scale: { vt: S }, parent: { vt: L }, area: { vt: { t: "rect" } }, style: { vt: S }, generation: { vt: E("locked", "none") }, show: { vt: S },
  description: { vt: S }, author: { vt: S }, license: { vt: S }, tags: { vt: S },
};

export function levenshtein(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
export function didYouMean(word: string, options: string[]): string | undefined {
  let best: string | undefined, bd = Infinity;
  for (const o of options) { const d = levenshtein(word.toLowerCase(), o.toLowerCase()); if (d < bd) { bd = d; best = o; } }
  return best && bd <= Math.max(2, Math.floor(word.length / 3)) ? best : undefined;
}

function checkValue(vt: VT, raw: string, what: string): string | null {
  const unq = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : null;
  switch (vt.t) {
    case "enum": if (!vt.values.includes(raw)) { const dm = didYouMean(unq ?? raw, vt.values); return `${what} must be one of: ${vt.values.join(", ")}. Got \`${raw}\`.${dm ? ` Did you mean \`${dm}\`?` : ""}`; } return null;
    case "number": case "int": {
      if (!/^-?\d+(\.\d+)?$/.test(raw)) return `${what} must be a ${vt.t === "int" ? "whole number" : "number"}, like 12${vt.t === "int" ? "" : " or 0.5"}. Got \`${raw}\`.`;
      const n = +raw; if (vt.t === "int" && !Number.isInteger(n)) return `${what} must be a whole number. Got \`${raw}\`.`;
      if (vt.min !== undefined && n < vt.min) return `${what} must be at least ${vt.min}. Got ${raw}.`;
      if (vt.max !== undefined && n > vt.max) return `${what} must be at most ${vt.max}. Got ${raw}.`;
      return null;
    }
    case "word": return unq !== null || /^[A-Za-z_][\w-]*$/.test(raw) ? null : `${what} must be a word like mountain, or text in double quotes. Got \`${raw}\`.`;
    case "string": return unq === null ? `${what} is text: put it in double quotes, like ${what.split(" ")[0]}="${raw}".` : null;
    case "link": return /^\[\[[^\]|#]+(#[^\]|]+)?(\|[^\]]+)?\]\]$/.test(raw) ? null : `${what} must be a link to a note, like [[${unq ?? raw.replace(/[[\]]/g, "")}]].`;
    case "ref": return /^[A-Za-z_][\w\-.]*$/.test(raw) ? null : `${what} must be the name of another feature in this file, without quotes. Got \`${raw}\`.`;
    case "bool": return raw === "yes" || raw === "no" ? null : `${what} must be yes or no. Got \`${raw}\`.`;
    case "rect": { const v = (unq ?? "").trim().split(/\s+/).map(Number); return unq !== null && v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? null : `${what} must be "x y width height" in quotes, with a positive width and height, like "1830 610 64 40". Got ${raw}.`; }
    case "points": return null; // checked with geometry
  }
}

/** Points from text; `parts` counts the points of each part of an area, between `|` marks (ADR 0010). */
function parsePoints(text: string): { pts: number[]; bad?: string; parts: number[] } {
  const pts: number[] = []; const parts: number[] = [];
  let inPart = 0;
  for (const tok of text.trim().split(/\s+/)) {
    if (!tok) continue;
    if (tok === "|") { parts.push(inPart); inPart = 0; continue; }
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(tok);
    if (!m) return { pts, bad: tok, parts };
    pts.push(+m[1], +m[2]); inPart++;
  }
  parts.push(inPart);
  return { pts, parts };
}

/** How a map link resolved inside its project (ADR 0007). */
export type MapLinkResult = "ok" | "missing" | "ambiguous" | "outside";
export interface ValidateOptions {
  /** Resolve a map link target (`cities/zyx` from `[[cities/zyx]]`) inside the map's project. Without it, map links are checked for syntax only. */
  resolveMap?: (target: string) => MapLinkResult;
}
export interface Validated { problems: Problem[]; names: Map<string, Stmt>; }

export function validate(doc: ZyxmDoc, opts: ValidateOptions = {}): Validated {
  const P: Problem[] = [];
  const err = (pos: { line: number; col: number }, code: string, message: string, suggestion?: string, severity: Problem["severity"] = "error") => P.push({ line: pos.line, col: pos.col, severity, code, message, suggestion });

  // --- frontmatter
  const fm = new Map<string, FrontEntry>();
  if (!doc.front) err({ line: 1, col: 1 }, "ZYXM001", "A .zyxm file starts with frontmatter between two `---` lines, with at least zyxm, name, level, seed and size. For example:\n---\nzyxm: 0.1\nname: Thettana\nlevel: world\nseed: 48213\nsize: 4096 x 2048\n---");
  else for (const f of doc.front) {
    if (f.kind !== "entry") continue;
    if (fm.has(f.key)) err(f.pos, "ZYXM003", `\`${f.key}\` is set twice in the frontmatter. Keep one.`);
    fm.set(f.key, f);
    const spec = FRONT[f.key];
    if (!spec) { const dm = didYouMean(f.key, Object.keys(FRONT)); err(f.pos, "ZYXM004", `Unknown frontmatter key \`${f.key}\`.${dm ? ` Did you mean \`${dm}\`?` : ` Known keys: ${Object.keys(FRONT).join(", ")}.`}`, dm, "warning"); continue; }
    const v = f.value;
    if (f.key === "zyxm") { if (!/^\d+\.\d+$/.test(v)) err(f.pos, "ZYXM003", `zyxm is the format version, like 0.1. Got \`${v}\`.`); else if (+v.split(".")[0] > 0 || +v > +FORMAT_VERSION) err(f.pos, "ZYXM005", `This file needs .zyxm ${v}; this reader knows ${FORMAT_VERSION}. Some features may be ignored.`, undefined, "warning"); continue; }
    if (f.key === "size") { if (!/^\d+(\.\d+)?\s*x\s*\d+(\.\d+)?$/.test(v)) err(f.pos, "ZYXM003", `size is "width x height" in map units, like 4096 x 2048. Got \`${v}\`.`); continue; }
    if (f.key === "style") { const st = v.trim().toLowerCase(); if (!STYLE_NAMES.includes(st)) { const dm = didYouMean(st, STYLE_NAMES); err(f.pos, "ZYXM038", `Unknown style \`${v}\`; the map is drawn in atlas.${dm ? ` Did you mean \`${dm}\`?` : ""} Built-in styles: ${STYLE_NAMES.join(", ")}.`, dm, "warning"); } continue; }
    if (f.key === "show") {
      for (const w of v.split(",").map((x) => x.trim()).filter(Boolean)) {
        if (SHOW_KINDS[w]) continue;
        const dm = didYouMean(w, Object.keys(SHOW_KINDS));
        err(f.pos, "ZYXM003", `show lists what is drawn, from: ${Object.keys(SHOW_KINDS).join(", ")}. Got \`${w}\`.${dm ? ` Did you mean \`${dm}\`?` : ""}`, dm);
      }
      continue;
    }
    if (f.key === "level" || f.key === "seed" || f.key === "parent" || f.key === "area" || f.key === "generation") { const m = checkValue(spec.vt, v, f.key); if (m) err(f.pos, "ZYXM003", m); }
  }
  const checkMapLink = (raw: string, pos: { line: number; col: number }, what: string) => {
    const m = /^\[\[([^\]|#]+)\]\]$/.exec(raw.replace(/^"|"$/g, ""));
    if (!m || !opts.resolveMap) return;
    const target = m[1].trim(); const r = opts.resolveMap(target);
    if (r === "missing") err(pos, "ZYXM034", `${what} links to \`${target}\`, but this project has no such map. Map links are paths inside the project folder, like [[cities/zyx]].`);
    else if (r === "ambiguous") err(pos, "ZYXM034", `${what} \`${target}\` matches more than one map in this project. Write its path from the project folder, like [[cities/${target}]].`);
    else if (r === "outside") err(pos, "ZYXM034", `${what} \`${target}\` points outside this project. Maps can only link to maps in the same project folder.`);
  };
  if (fm.has("parent")) checkMapLink(fm.get("parent")!.value, fm.get("parent")!.pos, "parent");
  for (const [k, s] of Object.entries(FRONT)) if (s.req && doc.front && !fm.has(k)) err({ line: 1, col: 1 }, "ZYXM002", `The frontmatter needs \`${k}:\`.${k === "seed" ? " Any whole number; the same seed always gives the same map." : k === "level" ? ` One of: ${LEVELS.join(", ")}.` : ""}`);
  const level = fm.get("level")?.value ?? "world";
  // step 2 (ADR 0009, 0010): a locked map's generated part never changes, so overrides find their feature by id alone
  const stepTwo = ["locked", "none"].includes(fm.get("generation")?.value.trim() ?? "");
  if (fm.has("parent") !== fm.has("area")) err((fm.get("parent") ?? fm.get("area"))!.pos, "ZYXM030", "A child map needs both `parent: [[Parent map]]` and `area: \"x y width height\"` (its area on the parent map).");
  if (fm.has("parent") && fm.has("area") && !doc.body.some((n) => n.kind === "stmt" && n.type === "inherited"))
    err(fm.get("parent")!.pos, "ZYXM036", "This child map has no `inherited(...)` section: its parent's coasts, water and rivers in the area are missing. Run `zyxm refresh` on this file, or open it in Obsidian and press Refresh.", undefined, "warning");
  if (fm.has("parent") && level === "world") err(fm.get("level")!.pos, "ZYXM030", "A map with a parent cannot be level world. Use region, city or district.");
  const size = /^(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)$/.exec(fm.get("size")?.value ?? "");
  const W = size ? +size[1] : Infinity, H = size ? +size[2] : Infinity;

  // --- collect names (whole file, any depth) for references
  const names = new Map<string, Stmt>();
  const walk = (nodes: Node[], prefix: string) => {
    for (const n of nodes) {
      if (n.kind !== "stmt") continue;
      if (n.form === "feature" && n.name) {
        const full = prefix + n.name;
        if (names.has(full)) err(n.pos, "ZYXM024", `The name \`${n.name}\` is already used on line ${names.get(full)!.pos.line}. Names must be unique; rename one, for example \`${n.name}_2\`.`);
        else names.set(full, n);
        if (n.type === "layer") walk(n.children, prefix); // layers do not prefix names
      } else if (n.form === "feature" && (n.type === "generated" || n.type === "inherited")) {
        walk(n.children, n.type === "generated" || n.type === "inherited" ? n.type + "." : prefix);
      }
    }
  };
  walk(doc.body, "");
  const allNames = [...names.keys()];
  const checkRef = (raw: string, pos: { line: number; col: number }, what: string, isEdit = false) => {
    if (names.has(raw)) return;
    // generated features are not listed in the file (ADR 0002): an override names them generated.<type>.<n>, and an
    // attribute may point at one too (capital=generated.settlement.12)
    const gen = /^generated\.([a-z-]+)\.(\d+)$/.exec(raw);
    if (gen) {
      if (!TYPES[gen[1]]) err(pos, "ZYXM025", `${what}: \`${gen[1]}\` is not a feature type. Generated features are named generated.<type>.<number>, like generated.forest.3.`);
      return;
    }
    const dm = didYouMean(raw, allNames);
    const hint = isEdit ? " Generated features are named generated.<id>, inherited ones inherited.<name>." : " Give the feature a name with `name is type(...)`, or remove this attribute.";
    err(pos, "ZYXM025", `${what} refers to \`${raw}\`, but nothing in this file has that name.${dm ? ` Did you mean \`${dm}\`?` : hint}`, dm);
  };

  // --- statements
  const visit = (nodes: Node[], ctx: { top: boolean; inLayer: boolean; section?: string }) => {
    for (const n of nodes) {
      if (n.kind !== "stmt") continue;
      if (n.form === "text") { if (ctx.section !== "intent") err(n.pos, "ZYXM027", "A quoted line on its own belongs in the `intent:` section."); continue; }
      if (n.form === "coords") continue; // checked with their feature
      if (n.form === "entry") {
        if (ctx.section === "world") checkWorldEntry(n);
        else err(n.pos, "ZYXM027", `\`${n.name}: ${n.text}\` is a setting of the \`world:\` section. Put it under \`world:\`, or write a feature as \`name is type(...)\`.`);
        continue;
      }
      if (n.form === "edit" || n.form === "delete") {
        if (ctx.section !== "overrides") err(n.pos, "ZYXM027", `\`${n.form}\` is only allowed inside the \`overrides:\` section.`);
        checkRef(n.name!, n.pos, `\`${n.form} ${n.name}\``, true);
        if (n.form === "edit") { const target = names.get(n.name!); if (target?.type) checkAttrs(n, target.type); }
        else for (const a of n.attrs) if (a.key !== "at") err(a.pos, "ZYXM022", `\`delete\` takes only at=, not \`${a.key || a.raw}\`.`);
        const at = n.attrs.find((a) => a.key === "at");
        const P = "-?\\d+(\\.\\d+)?,-?\\d+(\\.\\d+)?";
        if (at && !new RegExp(`^"${P}( ${P} ${P})?"$`).test(at.raw)) err(at.pos, "ZYXM022", `at= is where the feature is, as "x,y" in quotes, like at="1702,655", or for a line its start, middle and end, like at="10,20 40,35 80,30". Got ${at.raw}.`);
        if (!at && n.name!.startsWith("generated.") && !stepTwo) err(n.pos, "ZYXM032", `Add at="x,y" (where \`${n.name}\` is), so this override stays attached when the map is regenerated.`, undefined, "warning");
        continue;
      }
      const isSection = n.type! in SECTIONS && (n.form === "section" || n.type === "generated" || n.type === "inherited");
      if (isSection) {
        if (!ctx.top) err(n.pos, "ZYXM027", `\`${n.type}:\` is a section and must be written at the top level, not indented.`);
        if (n.form === "section" && (n.type === "generated" || n.type === "inherited") && n.type === "inherited") err(n.pos, "ZYXM023", "inherited needs from=[[Parent map]]: inherited(from=[[Thettana]], area=\"x y w h\"):");
        for (const a of n.attrs) { const vt = SECTIONS[n.type!].attrs[a.key]; if (!vt) err(a.pos, "ZYXM021", `\`${n.type}\` has no attribute \`${a.key}\`. Allowed: ${Object.keys(SECTIONS[n.type!].attrs).join(", ") || "none"}.`); else { const m = checkValue(vt, a.raw, a.key); if (m) err(a.pos, "ZYXM022", m); } }
        if (n.type === "inherited") { const fr = n.attrs.find((a) => a.key === "from"); if (fr) checkMapLink(fr.raw, fr.pos, "inherited from="); }
        visit(n.children, { top: false, inLayer: false, section: n.type });
        continue;
      }
      if (n.form === "section") {
        const dm = didYouMean(n.type!, Object.keys(SECTIONS));
        err(n.pos, "ZYXM020", `Unknown section \`${n.type}:\`. Sections are ${Object.keys(SECTIONS).join(", ")}.${dm ? ` Did you mean \`${dm}\`?` : ""}`, dm);
        continue;
      }
      if (ctx.section === "world") { err(n.pos, "ZYXM027", "The world section holds only `key: value` lines, like `type: archipelago` or `states: 12`."); continue; }
      if (ctx.section === "intent") { err(n.pos, "ZYXM027", "The intent section holds only quoted lines of text, like \"A crescent continent in the north.\""); continue; }
      if (ctx.section === "overrides") { err(n.pos, "ZYXM027", "The overrides section holds only `edit name(...)` and `delete name` lines. New hand-drawn features go in a layer."); continue; }
      const spec = TYPES[n.type!];
      if (!spec) {
        const dm = didYouMean(n.type!, Object.keys(TYPES));
        err(n.pos, "ZYXM020", `Unknown feature type \`${n.type}\`.${dm ? ` Did you mean \`${dm}\`?` : ""} Types: ${Object.keys(TYPES).join(", ")}.`, dm);
        continue;
      }
      if (spec.levels && !spec.levels.includes(level)) err(n.pos, "ZYXM027", `\`${n.type}\` is for ${spec.levels.join(" and ")} maps; this map is level ${level}. Make a child map for this area, or use settlement/marker here.`, undefined, "warning");
      if (n.type === "layer") {
        if (!ctx.top) err(n.pos, "ZYXM027", "A layer must be written at the top level, not inside another layer or section.");
        if (n.form === "generate") err(n.pos, "ZYXM027", "`generate` cannot make layers.");
        checkAttrs(n, "layer");
        visit(n.children, { top: false, inLayer: true, section: ctx.section });
        continue;
      }
      if (n.type === "submap") { const mp = n.attrs.find((a) => a.key === "map"); if (mp) checkMapLink(mp.raw, mp.pos, "submap map="); }
      if (n.type === "submap" && !ctx.top) err(n.pos, "ZYXM027", "submap lines are written at the top level of the parent map.");
      if (n.form === "generate") {
        const c = n.attrs.find((a) => a.key === "count");
        if (c && !/^\d+$/.test(c.raw)) err(c.pos, "ZYXM031", `count must be a whole number, like count=12. Got \`${c.raw}\`.`);
        if (n.attrs.some((a) => a.key === "name")) err(n.pos, "ZYXM022", "`generate` makes features with generated names; remove name=, or write the feature itself instead.");
        if (n.children.length) err(n.pos, "ZYXM027", "`generate` lines have no block of points: the generator places them.");
      }
      checkAttrs(n, n.type!);
      if (n.type === "stamp" && n.form === "feature") {
        const sym = n.attrs.find((a) => a.key === "symbol"); const set = n.attrs.some((a) => a.key === "set");
        if (!sym) err(n.pos, "ZYXM023", `A stamp needs symbol=, one of ${SYMBOL_NAMES.join(", ")}, or set= and symbol= for a custom one.`);
        else if (!set && !SYMBOLS[sym.raw.replace(/^"|"$/g, "")]) { const dm = didYouMean(sym.raw.replace(/^"|"$/g, ""), SYMBOL_NAMES); err(sym.pos, "ZYXM035", `\`${sym.raw}\` is not a built-in symbol.${dm ? ` Did you mean \`${dm}\`?` : ""} Built-in: ${SYMBOL_NAMES.join(", ")}. For your own, add set= (a folder under stamps/ in the project).`, dm); }
      }
      if (n.type === "route" && n.form === "feature") { // each stop is a place on this map, by name (O4)
        const st = n.attrs.find((a) => a.key === "stops");
        if (st) for (const name of st.raw.replace(/^"|"$/g, "").split(",").map((x) => x.trim()).filter(Boolean)) {
          if (names.has(name) || /^generated\.settlement\.\d+$/.test(name)) continue;
          const dm = didYouMean(name, allNames);
          err(st.pos, "ZYXM037", `The stop \`${name}\` is not a place on this map.${dm ? ` Did you mean \`${dm}\`?` : ""} Stops are names of settlements or markers, like stops="zyx, harrow".`, dm, "warning");
        }
      }
      if (n.type === "label" && !n.attrs.some((a) => a.key === "")) err(n.pos, "ZYXM023", "A label needs its text first, in quotes: label(\"Inner Sea\", x=120, y=40).");
      if (n.type === "submap") for (const k of ["map", "area"]) if (!n.attrs.some((a) => a.key === k)) err(n.pos, "ZYXM023", `submap needs ${k}=. Example: submap(map=[[Zoey's city]], area="1830 610 64 40")`);
      // geometry
      const coordLines = n.children.filter((c): c is Stmt => c.kind === "stmt" && c.form === "coords");
      const pAttr = n.attrs.find((a) => a.key === "points");
      if (coordLines.length && pAttr) err(pAttr.pos, "ZYXM026", "Give the points either in points=\"...\" or as lines under the feature, not both.");
      const other = n.children.filter((c) => c.kind === "stmt" && c.form !== "coords");
      for (const o of other) err((o as Stmt).pos, "ZYXM027", `Only lines of points (like 120,40 130,52) can be indented under \`${n.type}\`. Put other features at the same indent as \`${n.type}\`.`);
      let pts: number[] = []; let badPts = false; let parts: number[] = [];
      for (const cl of coordLines) { const r = parsePoints(cl.text!); if (parts.length) parts[parts.length - 1] += r.parts.shift()!; parts.push(...r.parts); if (r.bad) badPts = true; if (r.bad) err(cl.pos, "ZYXM026", `\`${r.bad}\` is not a point. Points are x,y pairs separated by spaces, like 120,40 130.5,52.`); for (const q of r.pts) pts.push(q); }
      if (pAttr) { const unq = pAttr.raw.replace(/^"|"$/g, ""); const r = parsePoints(unq); if (r.bad) err(pAttr.pos, "ZYXM026", `\`${r.bad}\` is not a point. Points are x,y pairs separated by spaces, like points="120,40 130.5,52".`); pts = r.pts; }
      if (pAttr) parts = parsePoints(pAttr.raw.replace(/^"|"$/g, "")).parts;
      const np = pts.length / 2;
      if (parts.length > 1 && spec.geom !== AREA) err(n.pos, "ZYXM026", `Only an area can have parts separated by |; a ${n.type} has one line of points.`);
      else if (parts.length > 1 && !badPts && parts.some((k) => k < 3)) err(n.pos, "ZYXM026", `Each part of an area needs at least 3 points between the | marks; \`${n.name ?? n.type}\` has a part with ${Math.min(...parts)}.`);
      if (np && spec.geom === POINT) err(n.pos, "ZYXM026", `A ${n.type} is a single point: use x= and y=, not a list of points.`);
      if (np && !badPts && spec.geom && parts.length < 2 && np < spec.geom) err(n.pos, "ZYXM026", `A ${n.type} needs at least ${spec.geom} points; it has ${np}.`);
      for (let k = 0; k < pts.length; k += 2) if (pts[k] < 0 || pts[k + 1] < 0 || pts[k] > W || pts[k + 1] > H) { err(n.pos, "ZYXM028", `Point ${pts[k]},${pts[k + 1]} of \`${n.name ?? n.type}\` is outside the map (size ${W} x ${H}).`, undefined, "warning"); break; }
      for (const xy of ["x", "y"]) { const a = n.attrs.find((q) => q.key === xy); if (a && /^-?\d/.test(a.raw) && (+a.raw < 0 || +a.raw > (xy === "x" ? W : H))) err(a.pos, "ZYXM028", `${xy}=${a.raw} is outside the map (size ${W} x ${H}).`, undefined, "warning"); }
      const hasX = n.attrs.some((a) => a.key === "x"), hasY = n.attrs.some((a) => a.key === "y");
      if (hasX !== hasY) err(n.pos, "ZYXM023", `Give both x= and y=, or neither (then the generator places \`${n.name ?? n.type}\` from its hints).`);
    }
  };
  const checkWorldEntry = (n: Stmt) => {
    const spec = WORLD_KEYS[n.name!];
    if (!spec) {
      const dm = didYouMean(n.name!, Object.keys(WORLD_KEYS));
      err(n.pos, "ZYXM021", `\`${n.name}\` is not a world setting.${dm ? ` Did you mean \`${dm}\`?` : ""} Settings: ${Object.keys(WORLD_KEYS).join(", ")}.`, dm);
      return;
    }
    const v = n.text!.trim();
    if (v === "random" || (spec.auto && v === "auto")) return;
    if (spec.values) {
      if (spec.values.includes(v)) return;
      const dm = didYouMean(v, spec.values);
      err(n.pos, "ZYXM022", `${n.name} must be random or one of: ${spec.values.join(", ")}. Got \`${v}\`.${dm ? ` Did you mean \`${dm}\`?` : ""}`, dm);
      return;
    }
    if (spec.triple) {
      const nums = v.replace(/^"|"$/g, "").split(",").map((x) => x.trim());
      const ok = /^".*"$/.test(v) && nums.length === 3 && nums.every((x, i) => /^-?\d+(\.\d+)?$/.test(x) && +x >= spec.triple![i][0] && +x <= spec.triple![i][1]);
      if (!ok) err(n.pos, "ZYXM022", `${n.name} is random, or three numbers in quotes: ${spec.doc}, each from ${spec.triple.map(([a, b]) => `${a} to ${b}`).join(", ")}. Got \`${v}\`.`);
      return;
    }
    if (!/^-?\d+(\.\d+)?$/.test(v) || +v < spec.min! || +v > spec.max!) err(n.pos, "ZYXM022", `${n.name} is random${spec.auto ? ", auto" : ""} or a number from ${spec.min} to ${spec.max}: ${spec.doc}. Got \`${v}\`.`);
  };
  const checkAttrs = (n: Stmt, type: string) => {
    const spec = TYPES[type]; if (!spec) return;
    const allowed: Record<string, VT> = { ...COMMON, ...spec.attrs, ...(n.form === "generate" ? { count: { t: "points" } as VT } : {}), ...(n.form === "edit" ? { at: { t: "points" } as VT } : {}) }; // generate's count is checked as ZYXM031
    const seen = new Set<string>();
    n.attrs.forEach((a, idx) => {
      if (a.key === "") { if (type !== "label" || idx !== 0) err(a.pos, "ZYXM022", `\`${a.raw}\` has no name. Write it as name=value.${type === "label" ? " Only a label's text comes first without a name." : ""}`); else if (!/^".*"$/.test(a.raw)) err(a.pos, "ZYXM022", `A label's text goes in double quotes: label("${a.raw}", ...).`); return; }
      if (seen.has(a.key)) err(a.pos, "ZYXM022", `\`${a.key}\` is given twice. Keep one.`);
      seen.add(a.key);
      const vt = allowed[a.key];
      if (!vt) { const dm = didYouMean(a.key, Object.keys(allowed)); err(a.pos, "ZYXM021", `\`${type}\` has no attribute \`${a.key}\`.${dm ? ` Did you mean \`${dm}\`?` : ""} Allowed: ${Object.keys(allowed).join(", ")}.`, dm); return; }
      const m = checkValue(vt, a.raw, a.key); if (m) { err(a.pos, "ZYXM022", m); return; }
      if (a.key === "shift" && !/^"\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*"$/.test(a.raw)) { err(a.pos, "ZYXM022", `shift is how far the land moves, as one "dx,dy" pair in map units, like shift="120,-40". Got \`${a.raw}\`.`); return; }
      if (vt.t === "ref") checkRef(a.raw, a.pos, `${a.key}=`);
    });
  };
  visit(doc.body, { top: true, inLayer: false });
  P.sort((a, b) => a.line - b.line || a.col - b.col);
  return { problems: P, names };
}

/** Parse + validate; problems from both. */
export function check(text: string, opts: ValidateOptions = {}) {
  const { doc, problems } = parse(text);
  const v = validate(doc, opts);
  return { doc, problems: [...problems, ...v.problems].sort((a, b) => a.line - b.line || a.col - b.col) };
}

/** One problem per line, as `file:line:col: severity code: message` (the zyxd `check` format). */
export function formatProblems(file: string, problems: Problem[]) {
  return problems.map((p) => `${file}:${p.line}:${p.col}: ${p.severity} ${p.code}: ${p.message.replace(/\n/g, " ")}`).join("\n");
}
