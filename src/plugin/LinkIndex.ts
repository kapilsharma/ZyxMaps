// Links between maps and notes in Obsidian (M5, O3, ADR 0007).
// - Obsidian indexes links in Markdown only. This class reports each map's note links to Obsidian's link
//   index (resolved and unresolved), so a note's backlinks, the graph and "unlinked" counts include maps.
// - When a note is renamed or moved, the maps that link to it are updated (if Obsidian's "Automatically
//   update internal links" is on, as for notes). When a map is renamed or moved inside its project, the
//   maps that link to it (parent, submap, inherited from) are updated with project-relative links.
import { App, TFile, type CachedMetadata, type LinkCache, type Plugin } from "obsidian";
import { findLinks, noteTargets, rewriteLinks } from "../engine/links.ts";
import { rewriteEmbedMaps } from "../engine/embed.ts";
import { linkFor, projectOf, resolveMapLink } from "../engine/project.ts";

const isMap = (f: { path: string }) => f.path.endsWith(".zyxm");

export class LinkIndex {
  /** For each map: note link target → resolved note path (null when the note does not exist). */
  private notes = new Map<string, Map<string, string | null>>();
  /** What was put in Obsidian's index per map, put back whenever Obsidian resolves links again (it clears non-Markdown files). */
  private entries = new Map<string, { resolved: Record<string, number>; unresolved: Record<string, number>; links: LinkCache[]; mtime: number; size: number }>();
  private applying = false;
  private app: App;
  constructor(private plugin: Plugin) { this.app = plugin.app; }

  start() {
    const p = this.plugin, v = this.app.vault;
    this.app.workspace.onLayoutReady(() => void this.indexAll());
    p.registerEvent(this.app.metadataCache.on("resolved", () => this.reapply()));
    this.registerUpdater();
    this.patchCache();
    p.registerEvent(v.on("modify", (f) => { if (f instanceof TFile && isMap(f)) void this.index(f); }));
    p.registerEvent(v.on("create", (f) => { if (!(f instanceof TFile)) return; if (isMap(f)) void this.index(f); else if (f.extension === "md") this.reresolve(); }));
    p.registerEvent(v.on("delete", (f) => { if (isMap(f)) this.forget(f.path); else this.reresolve(); }));
    p.registerEvent(v.on("rename", (f, oldPath) => { if (f instanceof TFile) void this.renamed(f, oldPath); }));
  }

  async indexAll() { for (const f of this.app.vault.getFiles()) if (isMap(f)) await this.index(f); }

  /** Read a map's note links and put them in Obsidian's link index. */
  async index(file: TFile, text?: string) {
    const t = text ?? (await this.app.vault.cachedRead(file));
    const mc = this.app.metadataCache; const resolved: Record<string, number> = {}, unresolved: Record<string, number> = {};
    const mine = new Map<string, string | null>();
    const links = linkCaches(t);
    for (const [target, n] of noteTargets(t)) {
      const dest = mc.getFirstLinkpathDest(target, file.path);
      mine.set(target, dest?.path ?? null);
      if (dest) resolved[dest.path] = (resolved[dest.path] ?? 0) + n; else unresolved[target] = (unresolved[target] ?? 0) + n;
    }
    this.notes.set(file.path, mine); this.entries.set(file.path, { resolved, unresolved, links, mtime: file.stat.mtime, size: file.stat.size });
    this.reapply(true);
  }

  /** Put every map's links in Obsidian's index; tell Obsidian's views when something changed (not in reply to its own event). */
  private reapply(announce = false) {
    if (this.applying) return; const mc = this.app.metadataCache; let changed = false;
    for (const [path, e] of this.entries) {
      if (JSON.stringify(mc.resolvedLinks[path]) !== JSON.stringify(e.resolved) || JSON.stringify(mc.unresolvedLinks[path]) !== JSON.stringify(e.unresolved)) changed = true;
      mc.resolvedLinks[path] = e.resolved; mc.unresolvedLinks[path] = e.unresolved;
    }
    if (announce && changed) { this.applying = true; try { mc.trigger("resolved"); } finally { this.applying = false; } }
  }

  private forget(path: string) {
    this.notes.delete(path); this.entries.delete(path); const mc = this.app.metadataCache;
    delete mc.resolvedLinks[path]; delete mc.unresolvedLinks[path]; mc.trigger("resolved");
  }

  /** A note appeared or went: links that pointed nowhere may now resolve, and the other way round. */
  private reresolve() {
    for (const path of this.notes.keys()) { const f = this.app.vault.getAbstractFileByPath(path); if (f instanceof TFile) void this.index(f); }
  }

  /**
   * Obsidian lists a file in a note's backlinks pane, and rewrites its links when a note is renamed, only
   * for Markdown and for file types with a "link updater" (Canvas has one). Maps get one too. This is an
   * Obsidian internal, used defensively: without it, renames are handled here and the pane misses maps.
   */
  private obsidianUpdates = false;
  private registerUpdater() {
    const lu = (this.app.metadataCache as unknown as { linkUpdaters?: Record<string, unknown> }).linkUpdaters;
    if (!lu || typeof lu !== "object" || "zyxm" in lu) return;
    const each = (path: string, cb: (ref: LinkCache) => void) => { for (const l of this.entries.get(path)?.links ?? []) cb(l); };
    lu.zyxm = {
      iterateReferences: (cb: (path: string, ref: LinkCache) => void) => { for (const path of this.entries.keys()) each(path, (r) => cb(path, r)); },
      iterateReferencesForFile: (path: string, cb: (ref: LinkCache) => void) => each(path, cb),
      applyUpdates: async (file: TFile, updates: { reference: LinkCache; change: string }[]) => {
        await this.app.vault.process(file, (text) => { // from the end, so earlier offsets stay right
          let t = text;
          for (const u of [...updates].sort((a, b) => b.reference.position.start.offset - a.reference.position.start.offset)) {
            const { start, end } = u.reference.position; let a = start.offset, b = end.offset;
            if (t.slice(a, b) !== u.reference.original) { a = t.indexOf(u.reference.original); if (a < 0) continue; b = a + u.reference.original.length; }
            t = t.slice(0, a) + u.change + t.slice(b);
          }
          return t;
        });
        await this.index(file);
      },
      renameSubpath: async () => { /* headings in notes: maps keep note=[[Note#Heading]] as written */ },
    };
    this.obsidianUpdates = true;
    this.plugin.register(() => { delete lu.zyxm; });
  }

  /**
   * Obsidian builds a note's backlinks from each source file's metadata (its links with their
   * positions), and its getCache gives every non-Markdown file an empty one. For maps it gives their note
   * links instead; every other file is left to Obsidian. Restored when the plugin unloads.
   */
  private patchCache() {
    const mc = this.app.metadataCache as unknown as { getCache?: (path: string) => CachedMetadata | null };
    const original = mc.getCache; if (typeof original !== "function") return;
    const entries = this.entries;
    mc.getCache = function (this: unknown, path: string) { const e = entries.get(path); return e ? { links: e.links } : original.call(this, path); };
    this.plugin.register(() => { mc.getCache = original; });
  }

  private get updateLinks(): boolean { return (this.app.vault as unknown as { getConfig(k: string): unknown }).getConfig("alwaysUpdateLinks") !== false; }

  private async renamed(file: TFile, oldPath: string) {
    if (isMap(file)) {
      const mine = this.notes.get(oldPath); this.notes.delete(oldPath); this.entries.delete(oldPath);
      const mc = this.app.metadataCache; delete mc.resolvedLinks[oldPath]; delete mc.unresolvedLinks[oldPath];
      if (mine) this.notes.set(file.path, mine);
      await this.mapMoved(file, oldPath);
      await this.index(file);
      return;
    }
    // a note: rewrite the maps that link to it (unless Obsidian does it, through the link updater)
    if (!this.updateLinks || this.obsidianUpdates) { this.reresolve(); return; }
    for (const [mapPath, links] of this.notes) {
      const targets = [...links].filter(([, dest]) => dest === oldPath).map(([t]) => t);
      if (!targets.length) continue;
      const map = this.app.vault.getAbstractFileByPath(mapPath); if (!(map instanceof TFile)) continue;
      const linktext = this.app.metadataCache.fileToLinktext(file, mapPath, true);
      await this.app.vault.process(map, (t) => rewriteLinks(t, "note", (target) => (targets.includes(target) ? linktext : null)));
    }
    this.reresolve();
  }

  /** A map moved: the maps of its project that linked to it get the new link (ADR 0007). */
  private async mapMoved(file: TFile, oldPath: string) {
    const now = this.app.vault.getFiles().map((f) => f.path);
    const before = now.map((p) => (p === file.path ? oldPath : p));
    const root = projectOf(file.path, now) ?? projectOf(oldPath, before);
    for (const p of now) {
      if (!p.endsWith(".zyxm") || (root !== null && !p.startsWith(root + "/") && p !== root)) continue;
      const map = this.app.vault.getAbstractFileByPath(p); if (!(map instanceof TFile)) continue;
      const text = await this.app.vault.cachedRead(map);
      if (!findLinks(text).some((l) => l.kind === "map")) continue;
      const from = p === file.path ? oldPath : p; // where this map was, to read its links as they were meant
      const next = rewriteLinks(text, "map", (t) => (resolveMapLink(t, from, before).path === oldPath ? linkFor(p, file.path, now) : null));
      if (next !== text) await this.app.vault.process(map, () => next);
    }
    // notes that show the map in a zyxmap block (O2): Obsidian does not see links inside code blocks
    const noExt = (x: string) => x.replace(/[.]zyxm$/, ""); const base = (x: string) => noExt(x.slice(x.lastIndexOf("/") + 1));
    const oldName = base(oldPath), newName = base(file.path);
    const uniqueBefore = before.filter((x) => x.endsWith(".zyxm") && base(x) === oldName).length === 1;
    const uniqueNow = now.filter((x) => x.endsWith(".zyxm") && base(x) === newName).length === 1;
    for (const md of this.app.vault.getMarkdownFiles()) {
      const text = await this.app.vault.cachedRead(md); if (!text.includes("zyxmap")) continue;
      const next = rewriteEmbedMaps(text, (t) => {
        const n = noExt(t), ext = t.endsWith(".zyxm") ? ".zyxm" : "";
        if (n === noExt(oldPath)) return noExt(file.path) + ext;
        if (!n.includes("/") && n === oldName && uniqueBefore) return (uniqueNow ? newName : noExt(file.path)) + ext;
        return null;
      });
      if (next !== text) await this.app.vault.process(md, () => next);
    }
  }
}

/** A map's note links as Obsidian describes links in a note: text, target and position (line, column, offset). */
function linkCaches(text: string): LinkCache[] {
  const starts = [0]; for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  const pos = (offset: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; } return { line: lo, col: offset - starts[lo], offset }; };
  const out: LinkCache[] = [];
  for (const l of findLinks(text)) {
    if (l.kind !== "note") continue;
    const start = l.start - 2, end = text.indexOf("]]", l.end) + 2; if (end < 2) continue;
    const original = text.slice(start, end); const alias = /\|([^\]]*)\]\]$/.exec(original)?.[1];
    out.push({ link: original.slice(2, -2).split("|")[0], original, ...(alias ? { displayText: alias } : {}), position: { start: pos(start), end: pos(end) } });
  }
  return out;
}
