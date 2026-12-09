// .zyxm draft 0.1 parser: text -> ZyxmDoc. Never throws on bad input; syntax problems are returned.
import type { Attr, FrontItem, Node, Problem, Stmt, ZyxmDoc } from "./ast.ts";

export interface ParseResult { doc: ZyxmDoc; problems: Problem[]; }

const IDENT = /^[A-Za-z_][A-Za-z0-9_\-.]*/;

/** Split a trailing `# comment` that is not inside a string or a [[link]]. */
export function splitComment(s: string): [string, string | undefined] {
  let inStr = false, link = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "[" && s[i + 1] === "[") { link++; i++; }
    else if (c === "]" && s[i + 1] === "]") { link--; i++; }
    else if (c === "#" && link === 0 && (i === 0 || /\s/.test(s[i - 1]))) return [s.slice(0, i).trimEnd(), s.slice(i)];
  }
  return [s, undefined];
}

/** Paren depth change of a line, ignoring strings. Returns [depth, unterminatedString]. */
function parenDepth(s: string, start = 0): [number, boolean] {
  let d = start, inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === "(") d++; else if (c === ")") d--;
  }
  return [d, inStr];
}

/** Split an attribute list body on top-level commas (and newlines when written one per line). */
function splitAttrs(body: string, line: number, col: number, problems: Problem[]): Attr[] {
  const out: Attr[] = [];
  let depth = 0, inStr = false, start = 0, link = 0;
  const parts: [string, number][] = [];
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (i < body.length) {
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === "[" && body[i + 1] === "[") { link++; i++; continue; }
      if (c === "]" && body[i + 1] === "]") { link--; i++; continue; }
      if (c === "(") depth++; else if (c === ")") depth--;
    }
    if (i === body.length || ((c === "," || c === "\n") && depth === 0 && link === 0)) { parts.push([body.slice(start, i), start]); start = i + 1; }
  }
  for (const [p, off] of parts) {
    const t = p.trim(); if (!t) continue;
    const lead = p.length - p.trimStart().length;
    // position: count newlines before this part
    const before = body.slice(0, off + lead); const nl = before.split("\n").length - 1;
    const pl = line + nl, pc = nl ? before.length - before.lastIndexOf("\n") : col + off + lead;
    const eq = t.indexOf("=");
    if (eq <= 0) {
      // positional value: only allowed for label text, written as the first value
      out.push({ key: "", raw: t, pos: { line: pl, col: pc } });
      continue;
    }
    const key = t.slice(0, eq).trim();
    if (!/^[A-Za-z][A-Za-z0-9\-]*$/.test(key)) problems.push({ line: pl, col: pc, severity: "error", code: "ZYXM010", message: `\`${key}\` is not a valid attribute name. Write attributes as name=value, for example kind=city.` });
    out.push({ key, raw: t.slice(eq + 1).trim(), pos: { line: pl, col: pc } });
  }
  return out;
}

export function parse(text: string): ParseResult {
  const problems: Problem[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  let i = 0;
  let front: FrontItem[] | null = null;
  if (lines[0] === "---") {
    front = []; i = 1; let closed = false;
    for (; i < lines.length; i++) {
      const l = lines[i];
      if (l === "---") { closed = true; i++; break; }
      const [content, comment] = splitComment(l);
      if (!content.trim()) { front.push({ kind: "comment", text: l }); continue; }
      const m = /^([A-Za-z][\w\-]*)\s*:\s*(.*)$/.exec(content);
      if (!m) { problems.push({ line: i + 1, col: 1, severity: "error", code: "ZYXM001", message: `Frontmatter lines are \`key: value\`. Could not read: ${l.trim()}` }); front.push({ kind: "comment", text: l }); continue; }
      front.push({ kind: "entry", key: m[1], value: m[2].trim(), pos: { line: i + 1, col: 1 }, comment });
    }
    if (!closed) problems.push({ line: 1, col: 1, severity: "error", code: "ZYXM001", message: "The frontmatter starts with `---` but has no closing `---` line." });
  }

  // Body: indentation-structured logical lines.
  const root: Node[] = [];
  const stack: { indent: number; children: Node[]; owner: Stmt | null }[] = [{ indent: -1, children: root, owner: null }];
  let expectBlock: Stmt | null = null; // last statement ended with ':'
  for (; i < lines.length; i++) {
    const raw = lines[i]; const lineNo = i + 1;
    if (!raw.trim()) { stack[stack.length - 1].children.push({ kind: "blank" }); continue; }
    const indent = raw.length - raw.trimStart().length;
    if (/\t/.test(raw.slice(0, indent))) problems.push({ line: lineNo, col: 1, severity: "error", code: "ZYXM011", message: "Indent with spaces (two per level), not tabs." });
    const t = raw.trimStart();
    if (expectBlock) {
      const parentIndent = Math.max(0, stack[stack.length - 1].indent);
      if (indent > parentIndent || (stack.length === 1 && indent > 0)) { stack.push({ indent, children: expectBlock.children, owner: expectBlock }); }
      else problems.push({ line: lineNo - 1, col: 1, severity: "error", code: "ZYXM011", message: `\`${expectBlock.name ?? expectBlock.type}\` ends with \`:\` but the next line is not indented. Indent its contents by two spaces, or remove the \`:\`.` });
      expectBlock = null;
    }
    while (stack.length > 1 && indent < stack[stack.length - 1].indent) stack.pop();
    if (t.startsWith("#")) {
      stack[stack.length - 1].children.push({ kind: "comment", text: t, indent, pos: { line: lineNo, col: indent + 1 } });
      continue;
    }
    const blockIndent = stack.length === 1 ? 0 : stack[stack.length - 1].indent;
    if (indent !== blockIndent) {
      problems.push({ line: lineNo, col: 1, severity: "error", code: "ZYXM011", message: indent > blockIndent
        ? "This line is indented more than the line above, but the line above does not end with `:`."
        : `This line's indent (${indent} spaces) does not match any block above it. Use ${blockIndent} spaces here.` });
    }
    // Join continuation lines while parentheses are open.
    let logical = raw.slice(indent); let endLine = i;
    let [content, comment] = splitComment(logical);
    let [depth, openStr] = parenDepth(content);
    while (depth > 0 && endLine + 1 < lines.length) {
      endLine++;
      const [c2, cm2] = splitComment(lines[endLine]);
      content += "\n" + c2; if (cm2) comment = cm2;
      [depth, openStr] = parenDepth(content);
    }
    if (openStr) problems.push({ line: lineNo, col: indent + 1, severity: "error", code: "ZYXM012", message: "A text value is missing its closing `\"`." });
    if (depth > 0) problems.push({ line: lineNo, col: indent + 1, severity: "error", code: "ZYXM012", message: "A `(` is never closed." });
    const multiline = endLine > i; i = endLine;
    const st = readStatement(content, lineNo, indent + 1, problems);
    if (!st) continue;
    st.multiline = multiline; st.comment = comment;
    stack[stack.length - 1].children.push(st);
    if (content.trimEnd().endsWith(":")) expectBlock = st;
  }
  if (expectBlock) problems.push({ line: lines.length, col: 1, severity: "error", code: "ZYXM011", message: `\`${expectBlock.name ?? expectBlock.type}\` ends with \`:\` but nothing is indented under it.` });
  return { doc: { front, body: root }, problems };
}

function readStatement(src: string, line: number, col: number, problems: Problem[]): Stmt | null {
  let s = src.trim();
  const blockColon = s.endsWith(":"); if (blockColon) s = s.slice(0, -1).trimEnd();
  const base: Stmt = { kind: "stmt", form: "feature", attrs: [], hasParens: false, multiline: false, children: [], pos: { line, col } };
  if (/^"/.test(s)) return { ...base, form: "text", text: s };
  if (/^-?\d/.test(s)) return { ...base, form: "coords", text: s };
  const entry = /^([a-z][a-z0-9-]*)\s*:\s+(\S.*)$/.exec(s); // `key: value`, as in the world: section
  if (entry && !blockColon && !s.includes("(")) return { ...base, form: "entry", name: entry[1], text: entry[2].trim() };
  let rest = s;
  const kw = /^(generate|edit|delete)\s+/.exec(rest);
  if (kw) { base.form = kw[1] as Stmt["form"]; rest = rest.slice(kw[0].length); }
  if (base.form === "feature") {
    const named = /^([A-Za-z_][A-Za-z0-9_\-]*)\s+is\s+/.exec(rest);
    if (named) { base.name = named[1]; rest = rest.slice(named[0].length); }
  }
  const id = IDENT.exec(rest);
  if (!id) { problems.push({ line, col, severity: "error", code: "ZYXM010", message: `Could not read this line. Expected \`name is type(attributes)\`, \`type(attributes)\`, \`generate type(...)\`, \`edit name(...)\` or \`delete name\`. Got: ${src.trim().slice(0, 60)}` }); return null; }
  rest = rest.slice(id[0].length);
  if (base.form === "edit" || base.form === "delete") base.name = id[0]; else base.type = id[0];
  if (rest.startsWith("(")) {
    const close = rest.lastIndexOf(")");
    if (close < 0) return base; // reported as unclosed already
    base.hasParens = true;
    const inner = rest.slice(1, close);
    // column of inner start = col + (src length before inner)
    const innerCol = col + src.indexOf("(") + 1;
    base.attrs = splitAttrs(inner, line, innerCol, problems);
    rest = rest.slice(close + 1);
  }
  if (rest.trim()) problems.push({ line, col: col + src.length - rest.length, severity: "error", code: "ZYXM010", message: `Unexpected text after the statement: \`${rest.trim().slice(0, 40)}\`. Put attributes inside the ( ).` });
  if (base.form === "feature" && !base.hasParens && !blockColon) {
    problems.push({ line, col, severity: "error", code: "ZYXM010", message: `\`${base.type}\` needs ( ) after it, like \`${base.type}()\`, or a \`:\` to start a section.` });
  }
  if (base.form === "feature" && !base.hasParens) base.form = "section";
  return base;
}
