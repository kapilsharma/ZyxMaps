// .zyxm draft 0.1 serializer: ZyxmDoc -> canonical text. Comments and blank lines are kept;
// attribute values are printed exactly as they were written, so parse+serialize is lossless
// for canonically formatted files (two-space indents, `, ` between attributes).
import type { Attr, FrontItem, Node, Stmt, ZyxmDoc } from "./ast.ts";

export function serialize(doc: ZyxmDoc): string {
  const out: string[] = [];
  if (doc.front) {
    out.push("---");
    for (const f of doc.front) out.push(f.kind === "comment" ? f.text : `${f.key}: ${f.value}${f.comment ? "  " + f.comment : ""}`);
    out.push("---");
  }
  writeNodes(doc.body, 0, out);
  return out.join("\n") + "\n";
}

function writeNodes(nodes: Node[], depth: number, out: string[]) {
  const pad = "  ".repeat(depth);
  for (const n of nodes) {
    if (n.kind === "blank") { out.push(""); continue; }
    if (n.kind === "comment") { out.push(" ".repeat(n.indent) + n.text); continue; }
    out.push(...stmtLines(n, pad));
    if (n.children.length) writeNodes(n.children, depth + 1, out);
  }
}

const attrText = (a: Attr) => (a.key ? `${a.key}=${a.raw}` : a.raw);

function stmtLines(s: Stmt, pad: string): string[] {
  const tail = (s.children.length || s.form === "section" ? ":" : "") + (s.comment ? "  " + s.comment : "");
  if (s.form === "text" || s.form === "coords") return [pad + s.text + (s.comment ? "  " + s.comment : "")];
  if (s.form === "entry") return [pad + s.name + ": " + s.text + (s.comment ? "  " + s.comment : "")];
  let head = "";
  if (s.form === "generate" || s.form === "edit" || s.form === "delete") head = s.form + " ";
  if (s.form === "edit" || s.form === "delete") head += s.name;
  else head += (s.name ? `${s.name} is ` : "") + s.type;
  if (!s.hasParens) return [pad + head + tail];
  if (!s.multiline) return [pad + head + "(" + s.attrs.map(attrText).join(", ") + ")" + tail];
  return [pad + head + "(", ...s.attrs.map((a) => pad + "  " + attrText(a)), pad + ")" + tail];
}

// ---- builders, for code that writes maps (linked-map creation, generators) ----

export const num = (n: number, dp = 1) => { const r = Math.round(n * 10 ** dp) / 10 ** dp; return Object.is(r, -0) ? "0" : String(r); };
export const str = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
export const link = (note: string) => `[[${note}]]`;

export function feature(type: string, attrs: [string, string][], opts: { name?: string; form?: Stmt["form"]; children?: Node[]; comment?: string } = {}): Stmt {
  return {
    kind: "stmt", form: opts.form ?? "feature", name: opts.name, type, hasParens: true, multiline: false,
    attrs: attrs.map(([key, raw]) => ({ key, raw, pos: { line: 0, col: 0 } })), children: opts.children ?? [], comment: opts.comment, pos: { line: 0, col: 0 },
  };
}
export function section(type: string, attrs: [string, string][] | null, children: Node[]): Stmt {
  const s = feature(type, attrs ?? [], { children }); s.hasParens = attrs !== null; if (!attrs) s.form = "section"; return s;
}
/** Coordinate lines, `perLine` points per line, so one moved point changes one line. */
export function coords(flat: ArrayLike<number>, perLine = 8, dp = 1): Stmt[] {
  const out: Stmt[] = [];
  for (let i = 0; i < flat.length; i += perLine * 2) {
    const parts: string[] = [];
    for (let k = i; k < Math.min(flat.length, i + perLine * 2); k += 2) parts.push(num(flat[k], dp) + "," + num(flat[k + 1], dp));
    out.push({ kind: "stmt", form: "coords", text: parts.join(" "), attrs: [], hasParens: false, multiline: false, children: [], pos: { line: 0, col: 0 } });
  }
  return out;
}
export function frontmatter(entries: [string, string][]): FrontItem[] {
  return entries.map(([key, value]) => ({ kind: "entry", key, value, pos: { line: 0, col: 0 } }));
}
