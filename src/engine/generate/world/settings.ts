// Ours, not adapted (ADR 0010): the `world:` section of a map, read into Azgaar's generation options, and the
// options as `world:` lines again (what each `random` line rolled, written at lock). The keys and their ranges are
// the validator's WORLD_KEYS; a line that is `random`, missing or unreadable keeps Azgaar's roll.
import type { WorldOptions } from "./context.ts";

/** What a `world:` section asks for; anything missing is rolled */
export interface WorldSettings {
  type?: string;
  cultureSet?: string;
  cultures?: number;
  states?: number;
  provinces?: number;
  /** 0: Azgaar's automatic number */
  towns?: number;
  religions?: number;
  sizeVariety?: number;
  growth?: number;
  temperature?: [equator: number, northPole: number, southPole: number];
  rain?: number;
  globe?: [size: number, latitude: number, longitude: number];
}

/** Our world type names to Azgaar's template ids */
const TEMPLATE_OF: Record<string, string> = { "high-island": "highIsland", "low-island": "lowIsland", "old-world": "oldWorld" };
/** Our culture set names to Azgaar's ids */
const SET_OF: Record<string, string> = { "all-world": "world", "high-fantasy": "highFantasy", "dark-fantasy": "darkFantasy", "random-names": "random" };
const invert = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const NAME_OF_TEMPLATE = invert(TEMPLATE_OF), NAME_OF_SET = invert(SET_OF);

const num = (v: string | undefined) => (v !== undefined && /^-?\d+(\.\d+)?$/.test(v.trim()) ? +v : undefined);
const triple = (v: string | undefined): [number, number, number] | undefined => {
  if (!v) return undefined;
  const parts = v.replace(/^"|"$/g, "").split(",").map((x) => num(x));
  return parts.length === 3 && parts.every((x) => x !== undefined) ? (parts as [number, number, number]) : undefined;
};

/** A map's `world:` lines as settings (keys as the validator knows them: type, culture-set, cultures…) */
export function readWorldSettings(lines: Record<string, string>): WorldSettings {
  const s: WorldSettings = {};
  const v = (k: string) => (lines[k] && lines[k] !== "random" ? lines[k].trim() : undefined);
  if (v("type")) s.type = TEMPLATE_OF[v("type")!] ?? v("type");
  if (v("culture-set")) s.cultureSet = SET_OF[v("culture-set")!] ?? v("culture-set");
  for (const [k, key] of [["cultures", "cultures"], ["states", "states"], ["provinces", "provinces"], ["religions", "religions"], ["size-variety", "sizeVariety"], ["growth", "growth"], ["rain", "rain"]] as const) {
    const n = num(v(k)); if (n !== undefined) s[key] = n;
  }
  if (v("towns") === "auto") s.towns = 0; else if (num(v("towns")) !== undefined) s.towns = num(v("towns"));
  const t = triple(v("temperature")); if (t) s.temperature = t;
  const g = triple(v("globe")); if (g) s.globe = g;
  return s;
}

/** Put the settings over Azgaar's rolls of the people and political options (before generation) */
export function applySettings(o: WorldOptions, s: WorldSettings): void {
  if (s.cultureSet) o.cultures.set = s.cultureSet;
  if (s.cultures !== undefined) o.cultures.limit = s.cultures;
  if (s.sizeVariety !== undefined) o.cultures.sizeVariety = o.states.sizeVariety = s.sizeVariety;
  if (s.growth !== undefined) o.cultures.growthRate = o.states.growthRate = s.growth;
  if (s.states !== undefined) o.states.limit = s.states;
  if (s.provinces !== undefined) o.provinces.ratio = s.provinces;
  if (s.towns !== undefined) o.burgs.limit = s.towns;
  if (s.religions !== undefined) o.religions.limit = s.religions;
  if (s.temperature) o.climate.temperature = { equator: s.temperature[0], northPole: s.temperature[1], southPole: s.temperature[2] };
  if (s.rain !== undefined) o.climate.precipitation = s.rain;
}

/** The options a world was generated with, as `world:` lines: what each `random` line rolled */
export function worldLines(o: WorldOptions): Record<string, string> {
  const { temperature, precipitation } = o.climate;
  const g = o.geography;
  return {
    type: NAME_OF_TEMPLATE[o.template] ?? o.template,
    "culture-set": NAME_OF_SET[o.cultures.set] ?? o.cultures.set,
    cultures: String(o.cultures.limit),
    states: String(o.states.limit),
    provinces: String(o.provinces.ratio),
    towns: o.burgs.limit ? String(o.burgs.limit) : "auto",
    religions: String(o.religions.limit),
    "size-variety": String(o.cultures.sizeVariety),
    growth: String(o.cultures.growthRate),
    temperature: `"${temperature.equator}, ${temperature.northPole}, ${temperature.southPole}"`,
    rain: String(precipitation),
    globe: `"${g.mapSize}, ${g.latitude}, ${g.longitude}"`,
  };
}
