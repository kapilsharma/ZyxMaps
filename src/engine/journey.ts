// Journeys (M5, O4): a character's route through the places of a map, and through the maps of a project.
//   zoey_arrives is route(who="Zoey", stops="aurel, harrow, zyx", part=1):
//     1205.8,335.8 1216.4,858.3 1211.5,622.1
// The stops are the map's own settlements and markers, by name; each stop's note (`note=[[Chapter 2]]`)
// is the chapter it belongs to. `part=` orders a character's routes across maps; without it, they go
// from the largest map to the smallest (world, region, city, district). Engine code: no Obsidian.
import type { Feature, MapModel } from "./model/map.ts";
import { quoted } from "./format/edit.ts";

export interface Stop { id: string; name: string; note?: string; x: number; y: number; feature: Feature | null }
export interface RoutePart { mapPath: string; mapName: string; level: string; route: Feature; who: string; part?: number; stops: Stop[] }

/** The stop names of a route: `stops="aurel, harrow, zyx"`. */
export const stopNames = (route: Feature): string[] => (route.attrs.stops ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** The places a route stops at, in order, found in its map by name (a stop that is not a place has no feature). */
export function stopsOf(route: Feature, m: Pick<MapModel, "features">): Stop[] {
  return stopNames(route).map((name) => {
    const f = m.features.find((x) => (x.id === name || x.id === "generated." + name) && x.kind === "point") ?? null;
    return { id: name, name: f?.label || name, note: f?.note, x: f?.points[0] ?? NaN, y: f?.points[1] ?? NaN, feature: f };
  });
}

/** Natural order of chapter names: "Chapter 2" before "Chapter 10". */
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** Every character's journey across the given maps: their routes, in order. */
export function journeys(maps: { path: string; model: MapModel }[]): Map<string, RoutePart[]> {
  const out = new Map<string, RoutePart[]>();
  for (const { path, model } of maps) for (const r of model.features) {
    if (r.type !== "route" || r.hidden) continue;
    const who = r.attrs.who?.trim() || "(no one)";
    const part: RoutePart = { mapPath: path, mapName: model.name, level: model.level, route: r, who, part: r.attrs.part ? Number(r.attrs.part) : undefined, stops: stopsOf(r, model) };
    (out.get(who) ?? out.set(who, []).get(who)!).push(part);
  }
  const LEVEL: Record<string, number> = { world: 0, region: 1, city: 2, district: 3 };
  for (const parts of out.values()) parts.sort((a, b) => {
    if (a.part !== undefined || b.part !== undefined) return (a.part ?? Infinity) - (b.part ?? Infinity);
    return (LEVEL[a.level] ?? 9) - (LEVEL[b.level] ?? 9) || natural(a.mapPath, b.mapPath);
  });
  return new Map([...out].sort((a, b) => natural(a[0], b[0])));
}

/** The statement for a new route through stops (each a place's name and position). */
export function routeStatement(id: string, who: string, stops: { name: string; x: number; y: number }[]): string[] {
  const r = (v: number) => String(Math.round(v * 10) / 10);
  const pts = stops.map((s) => `${r(s.x)},${r(s.y)}`);
  const lines: string[] = [];
  for (let i = 0; i < pts.length; i += 8) lines.push("  " + pts.slice(i, i + 8).join(" "));
  return [`${id} is route(who=${quoted(who)}, stops=${quoted(stops.map((s) => s.name).join(", "))}):`, ...lines];
}
