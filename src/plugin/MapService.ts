// Maps as they are shown, for whoever needs one (M5): the map view and its neighbours, exports and embeds.
// A map's file, built into a model, with its generated content from memory, the project's disk cache
// (ADR 0007) or the generator (a worker, ADR 0005). One per plugin, so all of them share the caches.
import { App, TFile } from "obsidian";
import { buildModel, type MapModel } from "../engine/model/map.ts";
import { parse } from "../engine/format/parser.ts";
import { CACHE_DIR, checkProjectFile, projectFileIn, projectOf } from "../engine/project.ts";
import { GENERATOR_VERSION, generatesAt, withGenerated } from "../engine/generate/pipeline.ts";
import { cacheKey, deserializeResult, generationText, serializeResult, type GenResult } from "../engine/generate/result.ts";
import type { Generator } from "./generator.ts";
import { lockedPath, readSnapshot, snapshotText, type Snapshot } from "../engine/lock.ts";
import { isWorldRegion, parentPart, type ParentPart } from "../engine/generate/parent-part.ts";
import { resolveMapLink } from "../engine/project.ts";

export class MapService {
  /** Generated results by cache key, shared by all views, exports and embeds. */
  memCache = new Map<string, GenResult>();
  /** Generations under way, by cache key: two embeds of one map wait for the same one. */
  private inflight = new Map<string, Promise<GenResult | null>>();
  constructor(readonly app: App, readonly generator: Generator) {}

  remember(key: string, res: GenResult) {
    this.memCache.delete(key); this.memCache.set(key, res);
    if (this.memCache.size > 8) this.memCache.delete(this.memCache.keys().next().value!);
  }

  /** Default style of each project (ADR 0007), by project folder; undefined when the project names none. */
  private projectStyles = new Map<string, string | undefined>();
  /** The project's default style for a map: a name, undefined if none, null if not read yet (see loadProjectStyle). */
  projectStyle(path: string): string | undefined | null {
    const dir = this.projectDir(path); return this.projectStyles.has(dir) ? this.projectStyles.get(dir) : null;
  }
  async loadProjectStyle(path: string): Promise<string | undefined> {
    const dir = this.projectDir(path); if (this.projectStyles.has(dir)) return this.projectStyles.get(dir);
    let style: string | undefined;
    const pf = projectFileIn(dir, this.app.vault.getFiles().map((f) => f.path));
    const f = pf ? this.app.vault.getAbstractFileByPath(pf) : null;
    if (f instanceof TFile) { const { file } = checkProjectFile(await this.app.vault.cachedRead(f)); style = typeof file?.style === "string" && file.style.trim() ? file.style.trim() : undefined; }
    this.projectStyles.set(dir, style); return style;
  }
  /** A project file changed: read the styles again when next needed. */
  forgetProjectStyles() { this.projectStyles.clear(); }

  /** The project folder of a map ("" for the vault root). */
  projectDir(path: string): string {
    const dir = projectOf(path, this.app.vault.getFiles().map((f) => f.path)) ?? (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    return dir === "/" ? "" : dir;
  }

  /** `<project>/.zyxmaps-cache/<map>.<key>.json` (ADR 0007): disposable, never needed for correctness. */
  cachePath(key: string, path: string) {
    const dir = this.projectDir(path); const name = path.slice(path.lastIndexOf("/") + 1).replace(/[.]zyxm$/, "");
    const base = (dir ? dir + "/" : "") + CACHE_DIR;
    return { dir: base, file: `${base}/${name}.${key}.json`, prefix: `${base}/${name}.` };
  }
  async readCache(key: string, path: string): Promise<GenResult | null> {
    const p = this.cachePath(key, path);
    try { if (!(await this.app.vault.adapter.exists(p.file))) return null; return deserializeResult(await this.app.vault.adapter.read(p.file), GENERATOR_VERSION); }
    catch { return null; }
  }
  async writeCache(key: string, res: GenResult, path: string) {
    const p = this.cachePath(key, path);
    try {
      const a = this.app.vault.adapter;
      if (!(await a.exists(p.dir))) await a.mkdir(p.dir);
      await a.write(p.file, serializeResult(res));
      for (const old of (await a.list(p.dir)).files) if (old.startsWith(p.prefix) && old !== p.file && /\.[0-9a-f]{16}\.json$/.test(old)) await a.remove(old);
    } catch (e) { console.warn("Zyx Maps: could not write the generation cache", e); }
  }

  /** Snapshots of locked maps (ADR 0008), by map path, with the file's modification time when read. */
  private snapshots = new Map<string, { mtime: number; snap: Snapshot | null }>();
  /** The snapshot of a locked map, or null when its file is missing or unreadable. */
  async readSnapshot(path: string): Promise<Snapshot | null> {
    const f = this.app.vault.getAbstractFileByPath(lockedPath(path));
    if (!(f instanceof TFile)) { this.snapshots.delete(path); return null; }
    const c = this.snapshots.get(path); if (c && c.mtime === f.stat.mtime) return c.snap;
    const snap = readSnapshot(await this.app.vault.read(f));
    this.snapshots.set(path, { mtime: f.stat.mtime, snap }); return snap;
  }
  /** Save what a map shows now as its snapshot (Lock), replacing an older one. */
  async writeSnapshot(path: string, res: GenResult, authored: MapModel) {
    const p = lockedPath(path); const text = snapshotText(res, authored);
    const f = this.app.vault.getAbstractFileByPath(p);
    if (f instanceof TFile) await this.app.vault.modify(f, text); else await this.app.vault.create(p, text);
    this.snapshots.delete(path);
  }
  forgetSnapshot(path: string) { this.snapshots.delete(path); }

  /** A custom stamp of a map's project: `stamps/<set>/<symbol>.svg` (D8), or null. */
  async stampSvg(mapPath: string, set: string, symbol: string): Promise<string | null> {
    const d = this.projectDir(mapPath); const f = this.app.vault.getAbstractFileByPath(`${d ? d + "/" : ""}stamps/${set}/${symbol}.svg`);
    return f instanceof TFile ? this.app.vault.cachedRead(f) : null;
  }
  /** The custom stamps a map uses, for an SVG (export, embeds). */
  async stampsFor(m: MapModel, mapPath: string): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const f of m.features) if (f.type === "stamp" && f.attrs.set) { const k = f.attrs.set + "/" + (f.attrs.symbol ?? ""); if (!(k in out)) { const t = await this.stampSvg(mapPath, f.attrs.set, f.attrs.symbol ?? ""); if (t) out[k] = t; } }
    return out;
  }

  /** A map file by link (`thettana`, `cities/zyx`, a vault path), from a note or another file. */
  resolve(link: string, from: string): TFile | null {
    const mc = this.app.metadataCache;
    for (const l of [link, link.endsWith(".zyxm") ? link : link + ".zyxm"]) { const f = mc.getFirstLinkpathDest(l, from); if (f && f.extension === "zyxm") return f; }
    const direct = this.app.vault.getAbstractFileByPath(link.endsWith(".zyxm") ? link : link + ".zyxm");
    if (direct instanceof TFile) return direct;
    const name = (link.split("/").pop() ?? link).replace(/\.zyxm$/, "");
    const matches = this.app.vault.getFiles().filter((f) => f.extension === "zyxm" && f.basename === name);
    return matches.length === 1 ? matches[0] : null;
  }

  /** The cache key of a map's generated content: its text (without overrides of generated features), and for a region
   * of a generated world what it takes from its parent (ADR 0011). */
  genKey(text: string, part: ParentPart | null): string {
    return cacheKey(generationText(text) + (part ? "\nparent-part " + part.hash : ""), GENERATOR_VERSION);
  }

  /** Parts of parents already made, by parent path, parent text, area and size: the parent is the same until it changes. */
  private parts = new Map<string, ParentPart>();
  /**
   * What a region of a generated world takes from its parent (ADR 0011): made from the parent as shown. Null for any
   * other map, and for a locked one (its snapshot is all it needs). `missing` when the parent cannot be read.
   */
  async parentPartFor(path: string, authored: MapModel): Promise<ParentPart | null | "missing"> {
    if (authored.level !== "region" || !authored.parent || !authored.area || authored.locked || authored.empty) return null;
    const parentPath = resolveMapLink(authored.parent, path, this.app.vault.getFiles().map((f) => f.path)).path;
    const f = parentPath ? this.app.vault.getAbstractFileByPath(parentPath) : null;
    if (!(f instanceof TFile)) return "missing";
    const text = await this.app.vault.cachedRead(f);
    if (!isWorldRegion(authored, buildModel(parse(text).doc))) return null;
    const key = [parentPath, cacheKey(text, "part"), authored.area.join(" "), authored.width, authored.height].join("|");
    const known = this.parts.get(key); if (known) return known;
    const shown = await this.displayModel(f.path); if (!shown) return "missing";
    const part = parentPart(shown, authored.area, authored.width, authored.height);
    this.parts.set(key, part); if (this.parts.size > 8) this.parts.delete(this.parts.keys().next().value!);
    return part;
  }

  /** The map at a path as it is shown: its features with its generated content. Null if there is no such file. */
  async displayModel(path: string): Promise<MapModel | null> {
    const f = this.app.vault.getAbstractFileByPath(path); if (!(f instanceof TFile)) return null;
    const text = await this.app.vault.cachedRead(f);
    const authored = buildModel(parse(text).doc);
    if (!authored.style) authored.style = await this.loadProjectStyle(path);
    if (!generatesAt(authored.level) || authored.empty) return authored; // generation: none: nothing is generated
    if (authored.locked) { const snap = await this.readSnapshot(path); if (snap) return withGenerated(authored, snap); } // ADR 0008
    const part = await this.parentPartFor(path, authored);
    if (part === "missing") return authored; // a region of a world it cannot find: nothing to draw it from
    if (part) authored.parentPart = part;
    const key = this.genKey(text, part);
    let res = this.memCache.get(key) ?? null;
    if (!res) {
      let p = this.inflight.get(key);
      if (!p) {
        p = (async () => { const c = await this.readCache(key, path); if (c) return c; try { const g = await this.generator.generate(authored, () => {}); void this.writeCache(key, g, path); return g; } catch { return null; } })();
        this.inflight.set(key, p); void p.finally(() => this.inflight.delete(key));
      }
      res = await p; if (!res) return authored;
    }
    this.remember(key, res);
    return withGenerated(authored, res);
  }
}
