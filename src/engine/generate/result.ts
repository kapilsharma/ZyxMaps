// What generation hands back to the view: small enough to send from a worker and to keep in the cache
// (ADR 0002). Engine code: no Obsidian or DOM; JSON-safe serialisation for the cache.
import type { Feature, Terrain } from "../model/map.ts";
import type { Filled, Generated } from "./pipeline.ts";
import { hashString } from "./random.ts";

export interface GenResult {
  version: string;
  features: Feature[];
  filled: Map<string, Filled>;
  names: Map<string, { name: string; culture: string }>;
  terrain: Terrain;
  timings: Record<string, number>;
  /** The world type of a random world (ADR 0009). */
  worldType?: string;
  /** A random world's options as `world:` lines, each `random` resolved (ADR 0010). */
  world?: Record<string, string>;
}

export function toResult(g: Generated): GenResult {
  return { version: g.version, features: g.features, filled: g.filled, names: g.names, terrain: g.terrain, timings: g.timings, ...(g.worldType ? { worldType: g.worldType } : {}), ...(g.world ? { world: g.world } : {}) };
}

/** Cache key: the file text and the generator version. Any change to the text regenerates. */
export function cacheKey(text: string, version: string): string {
  const a = hashString(version + "\n" + text), b = hashString(text.split("").reverse().join("") + version);
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

const f32 = (a: Float32Array) => Array.from(a, (v) => Math.round(v * 100) / 100);

export function serializeResult(r: GenResult): string {
  return JSON.stringify({
    zyxmCache: 1, version: r.version, timings: r.timings, ...(r.worldType ? { worldType: r.worldType } : {}), ...(r.world ? { world: r.world } : {}), features: r.features,
    filled: [...r.filled], names: [...r.names],
    terrain: { starts: Array.from(r.terrain.starts), polys: f32(r.terrain.polys), height: f32(r.terrain.height), biome: r.terrain.biome ? Array.from(r.terrain.biome) : null, spacing: r.terrain.spacing },
  });
}

/** Read a cached result; null if it is not a cache file of this format and generator version. */
export function deserializeResult(text: string, version: string): GenResult | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text) as Record<string, unknown>; } catch { return null; }
  if (j.zyxmCache !== 1 || j.version !== version) return null;
  const t = j.terrain as Record<string, number[] | number | null>;
  return {
    version, timings: j.timings as Record<string, number>, ...(typeof j.worldType === "string" ? { worldType: j.worldType } : {}), ...(j.world && typeof j.world === "object" ? { world: j.world as Record<string, string> } : {}), features: j.features as Feature[],
    filled: new Map(j.filled as [string, Filled][]), names: new Map(j.names as [string, { name: string; culture: string }][]),
    terrain: { starts: Int32Array.from(t.starts as number[]), polys: Float32Array.from(t.polys as number[]), height: Float32Array.from(t.height as number[]), biome: t.biome ? Uint8Array.from(t.biome as number[]) : undefined, spacing: t.spacing as number },
  };
}

/**
 * The part of the text generation depends on: everything except overrides of generated features, which
 * are applied after generation. Renaming, moving or deleting a generated feature therefore reuses the
 * cached result instead of generating again. (Overrides of the author's own features stay in the key:
 * they are applied before generation.)
 */
export function generationText(text: string): string {
  const out: string[] = []; let inOverrides = false; let skipDeeper = -1;
  for (const l of text.split("\n")) {
    const ind = l.length - l.trimStart().length;
    if (!l.trim()) continue; // blank lines never change what is generated
    if (/^overrides:\s*(#.*)?$/.test(l)) { inOverrides = true; continue; } // nor does the section header
    if (/^show:/.test(l)) continue; // nor does which kinds are shown (ADR 0010): that is applied after generation
    if (inOverrides && ind === 0) inOverrides = false;
    if (skipDeeper >= 0) { if (ind > skipDeeper) continue; skipDeeper = -1; }
    if (inOverrides && /^\s+(edit|delete)\s+generated\./.test(l)) { skipDeeper = ind; continue; }
    if (/^\s*[A-Za-z_][\w-]*\s+is\s+stamp\(/.test(l)) { skipDeeper = ind; continue; } // stamps are drawn over the map and never change generation
    if (/^[A-Za-z_][\w-]*\s+is\s+layer\(/.test(l)) continue; // nor do layer headers (generation ignores layers; the features under them stay)
    // a landmass's shift= moves it after generation: not part of what is generated
    const ls = inOverrides ? l : l.replace(/\(\s*shift="[^"]*"\s*,?\s*/, "(").replace(/,\s*shift="[^"]*"/, "");
    out.push(inOverrides ? "override " + l.trim() : ls); // the author's own overrides are applied before generation
  }
  return out.join("\n");
}
