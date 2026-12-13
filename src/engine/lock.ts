// Locked maps (ADR 0008): `generation: locked` in the frontmatter, and the generated part read from a
// snapshot file kept next to the map (`<map>.locked.json`) instead of from the generator. Engine code.
import type { Problem } from "./format/ast.ts";
import type { MapModel } from "./model/map.ts";
import { deserializeResult, serializeResult, type GenResult } from "./generate/result.ts";

/** The snapshot file of a map: `world.zyxm` → `world.locked.json`, in the same folder. */
export const lockedPath = (mapPath: string) => mapPath.replace(/\.zyxm$/i, "") + ".locked.json";

export interface Snapshot extends GenResult { /** What was asked for when locking: `generate` lines and named places without points. */ requests: string[]; }

/** What the map asks the generator for, each with its line: new ones after locking are not generated. */
export function requestsOf(m: MapModel): { key: string; line: number; what: string }[] {
  const out: { key: string; line: number; what: string }[] = [];
  for (const g of m.generate) {
    const attrs = Object.keys(g.attrs).sort().map((k) => `${k}=${g.attrs[k]}`).join(", ");
    out.push({ key: `generate ${g.type}(${attrs})`, line: g.line, what: `\`generate ${g.type}(${attrs})\`` });
  }
  for (const f of m.features) if (f.section === "layer" && (f.kind === "none" || f.filled)) out.push({ key: `place ${f.id}`, line: f.line, what: `\`${f.id}\`` });
  return out;
}

export function snapshotText(res: GenResult, m: MapModel): string {
  const body = serializeResult(res);
  const head = JSON.stringify({ _: "The generated part of a locked map (generation: locked), saved by Zyx Maps. Keep it with the map; unlock the map to generate it again.", zyxmLocked: 1, requests: requestsOf(m).map((r) => r.key) });
  return head.slice(0, -1) + "," + body.slice(1); // one object: the note first, then the result
}

/** Read a snapshot file; null if it is not one. Any generator version: that is the point of locking. */
export function readSnapshot(text: string): Snapshot | null {
  let j: { zyxmLocked?: number; version?: string; requests?: string[] };
  try { j = JSON.parse(text) as typeof j; } catch { return null; }
  if (j.zyxmLocked !== 1 || typeof j.version !== "string") return null;
  const r = deserializeResult(text, j.version); if (!r) return null;
  return { ...r, requests: Array.isArray(j.requests) ? j.requests : [] };
}

/** Warnings for a locked map: its snapshot is missing or unreadable (ZYXM039). Nothing asked for after locking is
 * warned about: a locked map is never generated again (ADR 0009, 0010). */
export function lockProblems(m: MapModel, snap: Snapshot | null, file: string): Problem[] {
  if (!m.locked || snap) return [];
  return [{ line: m.lockedLine ?? 1, col: 1, severity: "warning", code: "ZYXM039", message: `This map is locked, but its snapshot \`${file}\` is missing or unreadable, so it is generated from its text and may differ from the world that was locked. Put the file back next to the map.` }];
}

/**
 * The text with its `world:` section saying what each setting rolled (ADR 0010, at lock): a line written as
 * something other than `random` stays as written; a `random` or missing one gets its value. The section is added
 * after the intent (or after the frontmatter) if the map has none.
 */
export function setWorldLines(text: string, resolved: Record<string, string>): string {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const ls = text.split(/\r?\n/);
  const start = ls.findIndex((l) => /^world:\s*(#.*)?$/.test(l));
  const written = new Map<string, string>(); let end = start;
  if (start >= 0) {
    for (end = start + 1; end < ls.length && (ls[end].trim() === "" || /^\s/.test(ls[end])); end++) {
      const m = /^\s+([a-z][a-z0-9-]*)\s*:\s*(.*?)\s*$/.exec(ls[end]); if (m) written.set(m[1], m[2]);
    }
    while (end > start + 1 && ls[end - 1].trim() === "") end--;
  }
  const body = Object.keys(resolved).map((k) => { const w = written.get(k); return `  ${k}: ${w && w !== "random" ? w : resolved[k]}`; });
  for (const [k, v] of written) if (!(k in resolved)) body.push(`  ${k}: ${v}`); // a key this version does not know stays
  if (start >= 0) { ls.splice(start + 1, end - start - 1, ...body); return ls.join(nl); }
  const fmEnd = ls[0] === "---" ? ls.indexOf("---", 1) : -1;
  const intent = ls.findIndex((l) => /^intent:\s*(#.*)?$/.test(l));
  let at = fmEnd + 1;
  if (intent >= 0) { at = intent + 1; while (at < ls.length && (ls[at].trim() === "" || /^\s/.test(ls[at]))) at++; while (at > intent + 1 && ls[at - 1].trim() === "") at--; }
  const add = ["", "world:", ...body]; if (at < ls.length && ls[at].trim() !== "") add.push("");
  ls.splice(at, 0, ...add);
  return ls.join(nl).replace(/\n\n\n+/g, "\n\n");
}

/** The text with `generation: locked` added to or removed from the frontmatter. */
export function setLocked(text: string, on: boolean): string {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return text;
  const end = lines.indexOf("---", 1); if (end < 0) return text;
  const at = lines.findIndex((l, i) => i > 0 && i < end && /^generation:/.test(l));
  if (on) { if (at >= 0) lines[at] = "generation: locked"; else lines.splice(end, 0, "generation: locked"); }
  else if (at >= 0) lines.splice(at, 1);
  return lines.join(nl);
}
