// Text edits for the map editor (ADR 0002, 0006): every change made on the map becomes a small change
// to the .zyxm text. Each function takes the current text and returns the new text; everything not
// touched (comments, spacing, other statements) stays byte for byte. Engine code: no Obsidian, no DOM.
import { parse } from "./parser.ts";
import type { Node, Stmt } from "./ast.ts";
import { str } from "./serializer.ts";

const lines = (t: string) => t.split("\n");
const indentOf = (l: string) => l.length - l.trimStart().length;
const fmt = (v: number) => String(Math.round(v * 10) / 10);

/** Find an authored statement by feature id: its name, or `type@line` for unnamed ones. */
export function findStmt(text: string, id: string): Stmt | null {
  const { doc } = parse(text);
  const at = /^(.+)@(\d+)$/.exec(id);
  let found: Stmt | null = null;
  const walk = (nodes: Node[], prefix: string) => {
    for (const n of nodes) {
      if (found || n.kind !== "stmt") continue;
      if (n.form === "feature" && (at ? n.type === at[1] && n.pos.line === +at[2] : prefix + (n.name ?? "") === id && n.type !== "layer")) { found = n; return; }
      if (n.type === "layer" || n.type === "inherited" || n.type === "generated") walk(n.children, n.type === "layer" ? prefix : n.type + ".");
    }
  };
  walk(doc.body, "");
  return found;
}

/** First and last line (1-based) of a statement with its indented block. */
export function stmtLines(text: string, s: Stmt): [number, number] {
  const ls = lines(text); const start = s.pos.line; const ind = indentOf(ls[start - 1]);
  let end = start;
  // a statement whose attributes run over several lines ends at its closing parenthesis
  if (s.multiline) { let depth = 0; for (let i = start - 1; i < ls.length; i++) { for (const ch of ls[i]) { if (ch === "(") depth++; else if (ch === ")") depth--; } end = i + 1; if (depth <= 0) break; } }
  for (let i = end; i < ls.length; i++) {
    const l = ls[i]; if (!l.trim()) continue;
    if (indentOf(l) > ind) end = i + 1; else break;
  }
  return [start, end];
}

function replaceLines(text: string, from: number, to: number, newLines: string[]): string {
  const ls = lines(text); ls.splice(from - 1, to - from + 1, ...newLines); return ls.join("\n");
}

/** Offset of (line, col), both 1-based. */
function offsetOf(text: string, line: number, col: number): number {
  let off = 0; const ls = lines(text); for (let i = 0; i < line - 1; i++) off += ls[i].length + 1; return off + col - 1;
}

/** Offset of the `)` that closes the statement's attribute list. */
function closingParen(text: string, s: Stmt): number {
  let i = offsetOf(text, s.pos.line, s.pos.col); let depth = 0, inStr = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === "(") depth++; else if (c === ")") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Set (or with `raw` null, remove) one attribute of a statement. `key` "" is a label's text. */
export function setAttrOn(text: string, s: Stmt, key: string, raw: string | null): string {
  const a = key === "" ? s.attrs.find((x) => !x.key) : s.attrs.find((x) => x.key === key);
  if (a) {
    const start = offsetOf(text, a.pos.line, a.pos.col);
    const valueStart = key === "" ? start : start + key.length + 1;
    const valueEnd = valueStart + a.raw.length;
    if (raw !== null) return text.slice(0, valueStart) + raw + text.slice(valueEnd);
    // remove "key=value" and one neighbouring comma
    let from = start, to = valueEnd;
    const after = /^\s*,\s*/.exec(text.slice(to)); const before = /,\s*$/.exec(text.slice(0, from));
    if (after) to += after[0].length; else if (before) from -= before[0].length;
    return text.slice(0, from) + text.slice(to);
  }
  if (raw === null) return text;
  const close = closingParen(text, s); if (close < 0) return text;
  const item = key === "" ? raw : `${key}=${raw}`;
  if (s.multiline) { // own line, before the closing parenthesis
    const lineStart = text.lastIndexOf("\n", close - 1) + 1; const ind = " ".repeat(indentOf(text.slice(lineStart, close)) + 2);
    return text.slice(0, lineStart) + ind + item + "\n" + text.slice(lineStart);
  }
  const empty = !s.attrs.length;
  if (key === "") { // a label's text goes first, right after "("
    const open = text.indexOf("(", offsetOf(text, s.pos.line, s.pos.col));
    return text.slice(0, open + 1) + item + (empty ? "" : ", ") + text.slice(open + 1);
  }
  return text.slice(0, close) + (empty ? "" : ", ") + item + text.slice(close);
}

export function setAttr(text: string, id: string, key: string, raw: string | null): string {
  const s = findStmt(text, id); return s ? setAttrOn(text, s, key, raw) : text;
}

/** Coordinate lines for a block: 8 points per line (one moved point changes one line). */
export function coordLines(points: number[], indent: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < points.length; i += 16) { const seg: string[] = []; for (let k = i; k < Math.min(points.length, i + 16); k += 2) seg.push(fmt(points[k]) + "," + fmt(points[k + 1])); out.push(" ".repeat(indent) + seg.join(" ")); }
  return out;
}

/** Replace a statement's points: its block of coordinate lines (or points="..."), keeping the head. */
export function setPointsOn(text: string, s: Stmt, points: number[]): string {
  let t = text;
  if (s.attrs.some((a) => a.key === "points")) { t = setAttrOn(t, s, "points", null); s = reparse(t, s); }
  const [start, end] = stmtLines(t, s);
  const ls = lines(t); const ind = indentOf(ls[start - 1]);
  // head: the statement's own lines (several when its attributes run over lines)
  let headEnd = start;
  if (s.multiline) { let depth = 0; for (let i = start - 1; i < end; i++) { for (const ch of ls[i]) { if (ch === "(") depth++; else if (ch === ")") depth--; } headEnd = i + 1; if (depth <= 0) break; } }
  const head = ls.slice(start - 1, headEnd);
  const kept = ls.slice(headEnd, end).filter((l) => l.trim() && !/^-?\d/.test(l.trim())); // keep anything that is not a line of points
  const last = head.length - 1;
  if (!/:\s*(#.*)?$/.test(head[last])) head[last] = head[last].replace(/(\))(\s*(#.*)?)$/, "$1:$2");
  return replaceLines(t, start, end, [...head, ...coordLines(points, ind + 2), ...kept]);
}

function reparse(text: string, s: Stmt): Stmt { return findStmt(text, s.name ?? `${s.type}@${s.pos.line}`) ?? s; }

export function setPoints(text: string, id: string, points: number[]): string {
  const s = findStmt(text, id); return s ? setPointsOn(text, s, points) : text;
}

/** Remove a statement with its block. */
export function deleteFeature(text: string, id: string): string {
  const s = findStmt(text, id); if (!s) return text;
  const [a, b] = stmtLines(text, s); const t = replaceLines(text, a, b, []);
  // the layer's last feature gone: `story is layer():` with nothing under it is an error, so its colon goes too
  const layer = parse(t).doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "layer" && n.form === "feature" && n.pos.line < a && stmtLines(t, n)[1] === n.pos.line && /:\s*(#.*)?$/.test(lines(t)[n.pos.line - 1]));
  if (!layer) return t;
  const ls = lines(t); ls[layer.pos.line - 1] = ls[layer.pos.line - 1].replace(/:(\s*(#.*)?)$/, "$1"); return ls.join("\n");
}

/** Add a statement at the end of a layer (created at the end of the file, before `overrides:`, if missing). */
export function addToLayer(text: string, layer: string, statement: string[]): string {
  const { doc } = parse(text);
  const l = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "layer" && n.name === layer);
  if (l) {
    const [, end] = stmtLines(text, l); const ls = lines(text); const head = ls[l.pos.line - 1]; const ind = indentOf(head) + 2;
    if (!/:\s*(#.*)?$/.test(head)) ls[l.pos.line - 1] = head.replace(/(\s*(#.*)?)$/, ":$1"); // an empty layer gets its block again
    ls.splice(end, 0, ...statement.map((x) => " ".repeat(ind) + x)); return ls.join("\n");
  }
  const block = [`${layer} is layer():`, ...statement.map((x) => "  " + x)];
  return insertBeforeOverrides(text, block);
}

function insertBeforeOverrides(text: string, block: string[]): string {
  const ls = lines(text);
  const ov = ls.findIndex((l) => /^overrides:\s*(#.*)?$/.test(l));
  if (ov >= 0) { ls.splice(ov, 0, ...block, ""); return ls.join("\n"); }
  while (ls.length && ls[ls.length - 1] === "") ls.pop();
  return [...ls, "", ...block, ""].join("\n");
}

/** An override as a generated feature knows it (Feature.appliedEdits): target name and at= text. */
export interface OverrideKey { name: string; at: string }

/** The `overrides:` section's statement for a target (and at= text, when given), if any. */
function findOverride(text: string, target: string, form: "edit" | "delete", at?: string): Stmt | null {
  const { doc } = parse(text);
  const sec = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "overrides");
  const atOf = (c: Stmt) => c.attrs.find((a) => a.key === "at")?.raw.replace(/^"|"$/g, "") ?? "";
  return (sec?.children.find((c): c is Stmt => c.kind === "stmt" && c.form === form && c.name === target && (at === undefined || atOf(c) === at))) ?? null;
}

/** Add a line at the end of the `overrides:` section (created at the end of the file when missing); returns the text and its line. */
function appendOverride(text: string, line: string): [string, number] {
  const ls = lines(text); const ov = ls.findIndex((l) => /^overrides:\s*(#.*)?$/.test(l));
  if (ov < 0) { while (ls.length && ls[ls.length - 1] === "") ls.pop(); ls.push("", "overrides:", "  " + line, ""); return [ls.join("\n"), ls.length - 1]; }
  let end = ov + 1; while (end < ls.length && (ls[end].trim() === "" || indentOf(ls[end]) > 0)) end++; while (end > ov + 1 && ls[end - 1].trim() === "") end--;
  ls.splice(end, 0, "  " + line); return [ls.join("\n"), end + 1];
}

/**
 * Add or update an override of a generated feature (ADR 0006): `edit target(at="x,y", key=value, ...)`,
 * optionally with a block of new points. `existing` is the edit that already applies to the feature
 * (Feature.appliedEdits): that statement is updated. Without it a new statement is added, even if
 * another override names the same id: after a regeneration that one may apply to another feature.
 */
export function upsertOverride(text: string, target: string, at: number[], attrs: [string, string][], points?: number[], existing?: OverrideKey): string {
  let t = text; let s = existing ? findOverride(t, existing.name, "edit", existing.at) : null;
  if (!s) {
    const line = `edit ${target}(${[...(stepTwo(t) ? [] : [`at="${atText(at)}"`]), ...attrs.map(([k, v]) => `${k}=${v}`)].join(", ")})`;
    let n: number; [t, n] = appendOverride(t, line);
    s = overrideAtLine(t, n)!;
  } else {
    const key = existing!;
    for (const [k, v] of attrs) { t = setAttrOn(t, s, k, v); s = findOverride(t, key.name, "edit", key.at)!; }
  }
  if (points) t = setPointsOn(t, s, points);
  return t;
}

/** Delete a generated feature: `delete target(at=…)`. The edits that applied to it go; the delete keeps their at= if any. */
export function deleteGenerated(text: string, target: string, at: number[], existing: OverrideKey[] = []): string {
  let t = text; let atRaw = atText(at);
  for (const k of existing) { const e = findOverride(t, k.name, "edit", k.at); if (e) { const [a, b] = stmtLines(t, e); t = replaceLines(t, a, b, []); atRaw = k.at || atRaw; target = k.name; } }
  if (stepTwo(t)) atRaw = ""; // a locked map: the id alone finds the feature (ADR 0010)
  if (findOverride(t, target, "delete", atRaw)) return t;
  const line = atRaw ? `delete ${target}(at="${atRaw}")` : `delete ${target}`;
  const ls = lines(t); const ov = ls.findIndex((l) => /^overrides:\s*(#.*)?$/.test(l));
  if (ov < 0) { while (ls.length && ls[ls.length - 1] === "") ls.pop(); ls.push("", "overrides:", "  " + line, ""); }
  else { let end = ov + 1; while (end < ls.length && (ls[end].trim() === "" || indentOf(ls[end]) > 0)) end++; while (end > ov + 1 && ls[end - 1].trim() === "") end--; ls.splice(end, 0, "  " + line); }
  return ls.join("\n");
}

/** Step 2 (ADR 0009, 0010): `generation: locked` or `none`. Its generated part never changes, so overrides need no at=. */
export const stepTwo = (text: string) => /^generation:\s*(locked|none)\s*$/m.test(text.split(/^---\s*$/m)[1] ?? "");

/** at= text: one or more x,y pairs. */
const atText = (at: number[]) => { const out: string[] = []; for (let i = 0; i + 1 < at.length; i += 2) out.push(`${fmt(at[i])},${fmt(at[i + 1])}`); return out.join(" "); };

/** A text value for the file: `"Old Wood"`. */
export const quoted = (s: string) => str(s);

/** The override statement (edit or delete) that starts at a line, if any. */
function overrideAtLine(text: string, line: number): Stmt | null {
  const { doc } = parse(text);
  const sec = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "overrides");
  return (sec?.children.find((c): c is Stmt => c.kind === "stmt" && (c.form === "edit" || c.form === "delete") && c.pos.line === line)) ?? null;
}

/** Remove the override that starts at `line`, with its block of points (ADR 0006: the author drops an orphan). */
export function removeOverrideAt(text: string, line: number): string {
  const s = overrideAtLine(text, line); if (!s) return text;
  const [a, b] = stmtLines(text, s); const t = replaceLines(text, a, b, []);
  // the last one gone: drop the empty section too (an empty `overrides:` is an error)
  const { doc } = parse(t);
  const sec = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "overrides");
  if (!sec || sec.children.some((c) => c.kind === "stmt")) return t;
  const ls = lines(t); ls.splice(sec.pos.line - 1, 1);
  while (ls.length > 1 && ls[ls.length - 1] === "" && ls[ls.length - 2] === "") ls.pop();
  return ls.join("\n");
}

/**
 * Point the override at `line` to another generated feature (ADR 0006: the author re-attaches an
 * orphan): its target becomes `target` and its at= the new feature's position. Null if there is no
 * override there.
 */
export function retargetOverride(text: string, line: number, target: string, at: number[]): string | null {
  const s = overrideAtLine(text, line); if (!s || !s.name) return null;
  const ls = lines(text); const l = ls[line - 1];
  const i = l.indexOf(`${s.name}(`); if (i < 0) return null;
  ls[line - 1] = l.slice(0, i) + target + l.slice(i + s.name.length);
  let t = ls.join("\n");
  const s2 = overrideAtLine(t, line)!;
  t = setAttrOn(t, s2, "at", `"${atText(at)}"`);
  return t;
}

/** Remove an edit override, found by target name and at= text. */
export function removeOverride(text: string, key: OverrideKey): string {
  const s = findOverride(text, key.name, "edit", key.at); if (!s) return text;
  return removeOverrideAt(text, s.pos.line);
}

/** Remove one attribute from an edit override, found by target name and at= text. */
export function removeOverrideAttr(text: string, key: OverrideKey, attr: string): string {
  const s = findOverride(text, key.name, "edit", key.at); if (!s) return text;
  return setAttrOn(text, s, attr, null);
}
