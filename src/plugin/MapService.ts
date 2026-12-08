// Maps as they are shown, for whoever needs one (M5): the map view and its neighbours, exports and embeds.
// A map's file, built into a model, with its generated content from memory, the project's disk cache
// (ADR 0007) or the generator (a worker, ADR 0005). One per plugin, so all of them share the caches.
import { App, TFile } from "obsidian";
import { buildModel, type MapModel } from "../engine/model/map.ts";
import { parse } from "../engine/format/parser.ts";
import { CACHE_DIR, projectOf } from "../engine/project.ts";
import { GENERATOR_VERSION, withGenerated } from "../engine/generate/pipeline.ts";
import { cacheKey, deserializeResult, generationText, serializeResult, type GenResult } from "../engine/generate/result.ts";
import type { Generator } from "./generator.ts";

export class MapService {
  /** Generated results by cache key, shared by all views, exports and embeds. */
  memCache = new Map<string, GenResult>();
  constructor(private app: App, readonly generator: Generator) {}

  remember(key: string, res: GenResult) {
    this.memCache.delete(key); this.memCache.set(key, res);
    if (this.memCache.size > 8) this.memCache.delete(this.memCache.keys().next().value!);
  }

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

  /** The map at a path as it is shown: its features with its generated content. Null if there is no such file. */
  async displayModel(path: string): Promise<MapModel | null> {
    const f = this.app.vault.getAbstractFileByPath(path); if (!(f instanceof TFile)) return null;
    const text = await this.app.vault.cachedRead(f);
    const authored = buildModel(parse(text).doc);
    if (authored.level !== "world" && authored.level !== "region") return authored;
    const key = cacheKey(generationText(text), GENERATOR_VERSION);
    let res = this.memCache.get(key) ?? (await this.readCache(key, path));
    if (!res) { try { res = await this.generator.generate(authored, () => {}); } catch { return authored; } void this.writeCache(key, res, path); }
    this.remember(key, res);
    return withGenerated(authored, res);
  }
}
