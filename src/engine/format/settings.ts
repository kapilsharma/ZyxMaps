// Text edits for the generation panel (issue #10): each option the panel changes is one line of the map's text,
// so Ctrl+Z undoes it and an AI agent can make the same change. Everything else stays byte for byte, as in
// edit.ts. Engine code: no Obsidian, no DOM.
import { parse } from "./parser.ts";
import type { Node, Stmt } from "./ast.ts";
import { setAttrOn } from "./edit.ts";

const split = (text: string) => ({ nl: text.includes("\r\n") ? "\r\n" : "\n", ls: text.split(/\r?\n/) });

/** The text with a frontmatter line set (`key: value`), or removed (`value` null) */
export function setFront(text: string, key: string, value: string | null): string {
  const { nl, ls } = split(text);
  if (ls[0] !== "---") return text;
  const end = ls.indexOf("---", 1); if (end < 0) return text;
  const at = ls.findIndex((l, i) => i > 0 && i < end && new RegExp(`^${key}:`).test(l));
  if (value === null) { if (at >= 0) ls.splice(at, 1); }
  else if (at >= 0) ls[at] = `${key}: ${value}`;
  else ls.splice(end, 0, `${key}: ${value}`);
  return ls.join(nl);
}

/** A frontmatter value, or null */
export function getFront(text: string, key: string): string | null {
  const { ls } = split(text);
  if (ls[0] !== "---") return null;
  const end = ls.indexOf("---", 1);
  for (let i = 1; i < end; i++) { const m = new RegExp(`^${key}:\\s*(.*?)\\s*$`).exec(ls[i]); if (m) return m[1]; }
  return null;
}

/**
 * The text with one `world:` setting set, or removed (`value` null: back to random). The section is made after the
 * intent (or after the frontmatter) when the map has none, and removed when its last line goes.
 */
export function setWorldSetting(text: string, key: string, value: string | null): string {
  const { nl, ls } = split(text);
  const start = ls.findIndex((l) => /^world:\s*(#.*)?$/.test(l));
  if (start >= 0) {
    let end = start + 1; while (end < ls.length && (ls[end].trim() === "" || /^\s/.test(ls[end]))) end++;
    while (end > start + 1 && ls[end - 1].trim() === "") end--;
    const at = ls.findIndex((l, i) => i > start && i < end && new RegExp(`^\\s+${key}\\s*:`).test(l));
    if (value === null) {
      if (at < 0) return text;
      ls.splice(at, 1);
      const left = ls.slice(start + 1, end - 1).some((l) => l.trim() && !l.trim().startsWith("#"));
      if (!left) { ls.splice(start, end - 1 - start); if (ls[start - 1]?.trim() === "" && ls[start]?.trim() === "") ls.splice(start, 1); }
      return ls.join(nl);
    }
    if (at >= 0) ls[at] = `  ${key}: ${value}`; else ls.splice(end, 0, `  ${key}: ${value}`);
    return ls.join(nl);
  }
  if (value === null) return text;
  const fmEnd = ls[0] === "---" ? ls.indexOf("---", 1) : -1;
  const intent = ls.findIndex((l) => /^intent:\s*(#.*)?$/.test(l));
  let at = fmEnd + 1;
  if (intent >= 0) { at = intent + 1; while (at < ls.length && (ls[at].trim() === "" || /^\s/.test(ls[at]))) at++; while (at > intent + 1 && ls[at - 1].trim() === "") at--; }
  const add = ["", "world:", `  ${key}: ${value}`]; if (at < ls.length && ls[at].trim() !== "") add.push("");
  ls.splice(at, 0, ...add);
  return ls.join(nl).replace(/(\r?\n){3,}/g, nl + nl);
}

/** The `world:` settings as written: key to value */
export function worldSettingsOf(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of parse(text).doc.body) if (n.kind === "stmt" && n.type === "world") for (const c of n.children) if (c.kind === "stmt" && c.form === "entry") out[c.name!] = c.text!.trim();
  return out;
}

// the first `generate <type>(...)` statement, anywhere in the file
function findGenerate(text: string, type: string, kind?: string): Stmt | null {
  let found: Stmt | null = null;
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (found || n.kind !== "stmt") continue;
      if (n.form === "generate" && n.type === type && (!kind || n.attrs.find((a) => a.key === "kind")?.raw === kind)) { found = n; return; }
      walk(n.children);
    }
  };
  walk(parse(text).doc.body);
  return found;
}

/** The count a `generate <type>(count=…)` line asks for, or null when there is none */
export function generateCount(text: string, type: string, kind?: string): number | null {
  const s = findGenerate(text, type, kind); if (!s) return null;
  const c = s.attrs.find((a) => a.key === "count"); return c ? Number(c.raw) : null;
}

/** The text with a `generate <type>(…, count=N)` line asking for `count`: the first such line changed, or a new one
 * added at the end of the file */
export function setGenerateCount(text: string, type: string, count: number, kind?: string): string {
  const s = findGenerate(text, type, kind);
  if (s) return setAttrOn(text, s, "count", String(count));
  const { nl } = split(text);
  return text.replace(/\s*$/, "") + nl + `generate ${type}(${kind ? `kind=${kind}, ` : ""}count=${count})` + nl;
}

// the first wall drawn without points (`wall is wall(gates=4)`)
function findWall(text: string): Stmt | null {
  let found: Stmt | null = null;
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (found || n.kind !== "stmt") continue;
      if (n.form === "feature" && n.type === "wall" && !n.children.some((c) => c.kind === "stmt" && c.form === "coords") && !n.attrs.some((a) => a.key === "points")) { found = n; return; }
      walk(n.children);
    }
  };
  walk(parse(text).doc.body);
  return found;
}

/** The gates of the city's wall, as written, or null */
export function wallGates(text: string): number | null {
  const s = findWall(text); const g = s?.attrs.find((a) => a.key === "gates"); return g ? Number(g.raw) : null;
}

/** The text with the city wall's gates set: on the wall written without points, or a new `wall is wall(gates=N)` */
export function setWallGates(text: string, gates: number): string {
  const s = findWall(text);
  if (s) return setAttrOn(text, s, "gates", String(gates));
  const { nl } = split(text);
  return text.replace(/\s*$/, "") + nl + `city_wall is wall(gates=${gates})` + nl;
}

// the types a line without points asks the generator to place (ADR 0005); in a random world, the world places them
const PLACED = new Set(["landmass", "sea", "river", "mountain-range", "forest", "settlement", "road"]);
const drawn = (s: Stmt) => s.children.some((c) => c.kind === "stmt" && c.form === "coords") || s.attrs.some((a) => a.key === "points" || a.key === "at" || a.key === "x");

/**
 * The text of a world that draws its own land, turned into a random world (issue #10): the land goes, with every
 * line that asks the generator to place something (`generate …`, places without points) and every line that
 * names what went; so do overrides of what was generated (they were for the old world) and layers left empty.
 * Frontmatter, intent, `world:` and what was drawn by hand otherwise stay. One edit: Ctrl+Z brings it all back.
 */
export function toRandomWorld(text: string): string {
  const { nl } = split(text);
  let t = text.replace(/\r\n/g, "\n");
  const gone = new Set<string>();
  for (let pass = 0; pass < 8; pass++) {
    const drop: [number, number][] = [];
    const ls = t.split("\n");
    const range = (s: Stmt): [number, number] => {
      const ind = ls[s.pos.line - 1].length - ls[s.pos.line - 1].trimStart().length;
      let end = s.pos.line;
      if (s.multiline) { let depth = 0; for (let i = s.pos.line - 1; i < ls.length; i++) { for (const ch of ls[i]) { if (ch === "(") depth++; else if (ch === ")") depth--; } end = i + 1; if (depth <= 0) break; } }
      for (let i = end; i < ls.length; i++) { const l = ls[i]; if (!l.trim()) continue; if (l.length - l.trimStart().length > ind) end = i + 1; else break; }
      return [s.pos.line, end];
    };
    const names = (s: Stmt) => s.attrs.some((a) => gone.has(a.raw) || a.raw.split(/[\s,]+/).some((w) => gone.has(w)));
    for (const n of parse(t).doc.body) {
      if (n.kind !== "stmt") continue;
      if (n.form === "section" && n.type === "overrides") { drop.push(range(n)); continue; }
      const inLayer = n.form === "feature" && n.type === "layer";
      const items = inLayer ? n.children : n.form === "section" ? [] : [n];
      const asked: Stmt[] = []; let kept = 0;
      for (const c of items) {
        if (c.kind !== "stmt") continue;
        const ask = c.form === "generate" || (c.form === "feature" && (c.type === "landmass" || (PLACED.has(c.type!) && !drawn(c)))) || names(c);
        if (ask) { asked.push(c); if (c.name) gone.add(c.name); } else kept++;
      }
      // a layer left empty goes whole (its lines once, not again for each statement in it)
      if (inLayer && kept === 0 && asked.length) drop.push(range(n)); else for (const c of asked) drop.push(range(c));
    }
    if (!drop.length) break;
    const out = t.split("\n");
    for (const [a, b] of drop.sort((x, y) => y[0] - x[0])) out.splice(a - 1, b - a + 1);
    t = out.join("\n");
  }
  t = t.replace(/\n{3,}/g, "\n\n").replace(/\s*$/, "\n");
  return t.replace(/\n/g, nl);
}
