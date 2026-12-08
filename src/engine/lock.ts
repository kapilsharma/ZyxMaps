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
  try { j = JSON.parse(text); } catch { return null; }
  if (j.zyxmLocked !== 1 || typeof j.version !== "string") return null;
  const r = deserializeResult(text, j.version); if (!r) return null;
  return { ...r, requests: Array.isArray(j.requests) ? j.requests : [] };
}

/** Warnings for a locked map: its snapshot is missing (ZYXM039), or it asks for things added after locking (ZYXM040). */
export function lockProblems(m: MapModel, snap: Snapshot | null, file: string): Problem[] {
  if (!m.locked) return [];
  if (!snap) return [{ line: m.lockedLine ?? 1, col: 1, severity: "warning", code: "ZYXM039", message: `This map is locked, but its snapshot \`${file}\` is missing or unreadable, so it is generated from its text. Put the file back next to the map, or lock the map again.` }];
  const had = new Set(snap.requests);
  return requestsOf(m).filter((r) => !had.has(r.key) && !(r.key.startsWith("place ") && snap.filled.has(r.key.slice(6)))).map((r) => ({
    line: r.line, col: 1, severity: "warning" as const, code: "ZYXM040",
    message: `This map is locked, so ${r.what} is not generated. Unlock the map to generate it, or draw it yourself.`,
  }));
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
