// Seeded randomness (ADR 0005): one random function per step, from the map seed and the step's name,
// so a change in one step does not reshuffle the steps after it. Math.random is never used.

export type Random = () => number;

/** FNV-1a hash of a string, as an unsigned 32-bit integer. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function mulberry32(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The random function for one step of the pipeline. */
export function randomFor(seed: number, step: string): Random {
  return mulberry32((Math.imul(seed >>> 0, 0x9e3779b1) ^ hashString(step)) >>> 0);
}

export const between = (r: Random, a: number, b: number) => a + (b - a) * r();
export const intBetween = (r: Random, a: number, b: number) => Math.floor(a + (b - a + 1) * r());
export function pick<T>(r: Random, items: readonly T[]): T { return items[Math.floor(r() * items.length)]; }
