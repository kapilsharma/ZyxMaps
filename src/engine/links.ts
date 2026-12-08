// Links in a map's text (M5, ADR 0007): links to notes (`note=[[Chapter 3]]`) and links to other maps
// (`parent: [[thettana]]`, `submap(map=[[cities/zyx]])`, `inherited(from=[[thettana]])`, a settlement's
// `submap=[[cities/zyx]]`). Found by position, so a rename can rewrite exactly the link target and
// keep any `#heading` or `|alias`. Engine code: no Obsidian.

export type LinkKind = "note" | "map";
export interface Link { kind: LinkKind; target: string; /** offsets of the target inside the text */ start: number; end: number; }

const KEYS: Record<string, LinkKind> = { note: "note", map: "map", from: "map", submap: "map", parent: "map" };

/** Every link in the text with its kind: `key=[[target#h|alias]]` or the frontmatter's `parent: [[target]]`. */
export function findLinks(text: string): Link[] {
  const out: Link[] = [];
  const re = /(?:^|[\s(,])([a-z-]+)(=|:\s*)\[\[([^\]|#]+)/gm;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const key = m[1]; const kind = KEYS[key]; if (!kind) continue;
    if (m[2] !== "=" && key !== "parent") continue; // only `parent:` in the frontmatter uses a colon
    const start = m.index + m[0].length - m[3].length;
    out.push({ kind, target: m[3].trim(), start, end: start + m[3].length });
  }
  return out;
}

/**
 * Rewrite the targets of links of one kind: `to(target)` gives the new target, or null to leave it.
 * Headings and aliases stay. Returns the text unchanged when nothing changes.
 */
export function rewriteLinks(text: string, kind: LinkKind, to: (target: string) => string | null): string {
  let out = "", at = 0;
  for (const l of findLinks(text)) {
    if (l.kind !== kind) continue;
    const next = to(l.target); if (next === null || next === l.target) continue;
    out += text.slice(at, l.start) + next; at = l.end;
  }
  return at ? out + text.slice(at) : text;
}

/** The note links of a map, counted by target (for Obsidian's link index). */
export function noteTargets(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of findLinks(text)) if (l.kind === "note") out.set(l.target, (out.get(l.target) ?? 0) + 1);
  return out;
}
