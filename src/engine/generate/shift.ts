// Moving land with what is on it: a landmass's `shift="dx,dy"` moves the land, its relief and everything
// the generator made on it (rivers, forests, ranges, settlements, roads, lakes) by dx,dy map units,
// after generation and overrides. Features the author placed with their own coordinates are not shifted:
// the editor moves them in the text instead. Engine code.
import type { Feature, Terrain } from "../model/map.ts";
import { pointInPolygon } from "../geometry/polygon.ts";

/** A `shift` value as [dx, dy], or null when missing or not one `dx,dy` pair. */
export function parseShift(v: string | undefined): [number, number] | null {
  const m = v ? /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v) : null;
  return m ? [+m[1], +m[2]] : null;
}

/**
 * Whether a feature lies on a land outline: a point inside it; an area or group with most points inside;
 * a line (river, road) that starts inside or has a third of its points inside, since a river often
 * runs on past the coast to its mouth.
 */
export function onLand(f: Feature, outline: number[]): boolean {
  const p = f.points; const n = p.length / 2; if (!n || outline.length < 6) return false;
  if (f.type === "label" && f.attrs.x !== undefined) return pointInPolygon(+f.attrs.x, +f.attrs.y, outline);
  if (f.kind === "point") return pointInPolygon(p[0], p[1], outline);
  let inside = 0; for (let i = 0; i < p.length; i += 2) if (pointInPolygon(p[i], p[i + 1], outline)) inside++;
  if (f.kind === "line") return pointInPolygon(p[0], p[1], outline) || inside * 3 >= n;
  return inside * 2 > n;
}

/** What moves with a landmass: features on it, never other landmasses or the land itself. */
export function contentsOf(land: Feature, features: Feature[]): Feature[] {
  return features.filter((f) => f !== land && f.type !== "landmass" && f.kind !== "none" && !f.hidden && f.section !== "inherited" && onLand(f, land.points));
}

/**
 * Apply the shifts of all landmasses that have one (in place, on features whose points are their own
 * copies: new arrays are assigned, never changed). `generated(f)` says whether a feature's geometry came
 * from the generator. Returns the terrain with the cells of shifted land moved (a copy), or the same one.
 */
export function applyShifts(features: Feature[], generated: (f: Feature) => boolean, terrain?: Terrain): Terrain | undefined {
  const lands = features.filter((f) => f.type === "landmass" && f.kind === "area" && parseShift(f.attrs.shift));
  if (!lands.length) return terrain;
  const claimed = new Set<Feature>();
  let polys: Float32Array | null = null; const moved = terrain ? new Uint8Array(terrain.starts.length) : null;
  for (const land of lands) {
    const [dx, dy] = parseShift(land.attrs.shift)!; if (!dx && !dy) continue;
    const outline = land.points;
    const items = contentsOf(land, features).filter((f) => !claimed.has(f) && generated(f));
    for (const f of [land, ...items]) {
      claimed.add(f);
      f.points = f.points.map((v, i) => v + (i % 2 ? dy : dx));
      f.shift = [dx, dy];
    }
    if (terrain && moved) {
      const { starts } = terrain; polys ??= new Float32Array(terrain.polys);
      for (let c = 0; c + 1 < starts.length; c++) {
        if (moved[c]) continue;
        let x = 0, y = 0; const a = starts[c], b = starts[c + 1]; if (b <= a) continue;
        for (let k = a; k < b; k += 2) { x += terrain.polys[k]; y += terrain.polys[k + 1]; }
        const m = (b - a) / 2;
        if (!pointInPolygon(x / m, y / m, outline)) continue;
        moved[c] = 1;
        for (let k = a; k < b; k += 2) { polys[k] += dx; polys[k + 1] += dy; }
      }
    }
  }
  if (!polys || !terrain || !moved) return terrain;
  // moved cells are drawn last, so the sea cells where the land now lies never cover them
  const order: number[] = []; const n = terrain.starts.length - 1;
  for (let c = 0; c < n; c++) if (!moved[c]) order.push(c);
  for (let c = 0; c < n; c++) if (moved[c]) order.push(c);
  const starts = new Int32Array(n + 1), out = new Float32Array(polys.length), height = new Float32Array(n);
  const biome = terrain.biome ? new Uint8Array(n) : undefined;
  let at = 0;
  order.forEach((c, k) => {
    const a = terrain.starts[c], b = terrain.starts[c + 1];
    starts[k] = at; out.set(polys.subarray(a, b), at); at += b - a;
    height[k] = terrain.height[c]; if (biome) biome[k] = terrain.biome![c];
  });
  starts[n] = at;
  return { ...terrain, starts, polys: out, height, biome };
}

/** Points as the generator and overrides placed them: shown points less the land's shift. */
export function unshifted(f: Feature, points: number[]): number[] {
  if (!f.shift) return points;
  const [dx, dy] = f.shift; return points.map((v, i) => v - (i % 2 ? dy : dx));
}
