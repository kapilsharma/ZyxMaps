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
}

export function toResult(g: Generated): GenResult {
  return { version: g.version, features: g.features, filled: g.filled, names: g.names, terrain: g.terrain, timings: g.timings };
}

/** Cache key: the file text and the generator version. Any change to the text regenerates. */
export function cacheKey(text: string, version: string): string {
  const a = hashString(version + "\n" + text), b = hashString(text.split("").reverse().join("") + version);
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

const f32 = (a: Float32Array) => Array.from(a, (v) => Math.round(v * 100) / 100);

export function serializeResult(r: GenResult): string {
  return JSON.stringify({
    zyxmCache: 1, version: r.version, timings: r.timings, features: r.features,
    filled: [...r.filled], names: [...r.names],
    terrain: { starts: Array.from(r.terrain.starts), polys: f32(r.terrain.polys), height: f32(r.terrain.height), biome: r.terrain.biome ? Array.from(r.terrain.biome) : null, spacing: r.terrain.spacing },
  });
}

/** Read a cached result; null if it is not a cache file of this format and generator version. */
export function deserializeResult(text: string, version: string): GenResult | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(text); } catch { return null; }
  if (j.zyxmCache !== 1 || j.version !== version) return null;
  const t = j.terrain as Record<string, number[] | number | null>;
  return {
    version, timings: j.timings as Record<string, number>, features: j.features as Feature[],
    filled: new Map(j.filled as [string, Filled][]), names: new Map(j.names as [string, { name: string; culture: string }][]),
    terrain: { starts: Int32Array.from(t.starts as number[]), polys: Float32Array.from(t.polys as number[]), height: Float32Array.from(t.height as number[]), biome: t.biome ? Uint8Array.from(t.biome as number[]) : undefined, spacing: t.spacing as number },
  };
}
