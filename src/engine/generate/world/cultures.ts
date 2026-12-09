// Adapted from Azgaar's Fantasy Map Generator: src/model/society/cultures-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate`, `expand`, `defineNames`, `getRiverCost` and `getTypeCost`. The culture
// sets are in ./culture-sets.ts. Changes (ADR 0009, issue #5): `pack`, `grid`, `options` and Math.random come
// from the World and random function passed in; d3's quadtree is a scan of the few centres placed so far; the
// FlatQueue is ./utils.ts's PriorityQueue. Left out: locked cultures (a locked map is never generated again),
// colours and emblems (drawing, issue #9), the climate warnings and the editing API (add, rename, remove…).
import type { Random } from "../random.ts";
import type { Culture, CultureType, World } from "./context.ts";
import { CULTURE_SETS, getDefault } from "./culture-sets.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { abbreviate, type NamesGenerator } from "./names.ts";
import { P, PriorityQueue, minmax, rand, rn } from "./utils.ts";

const DEFAULT_CULTURE_TYPE: CultureType = "Generic";
const DEFAULT_DEVELOPMENT = 33; // Azgaar's src/data/development.ts

/** A random culture's level by name, 15–42: drawing a number would shift the random sequence */
function getNameDevelopment(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return 15 + ((hash >>> 0) % 28);
}

// Math.round(min + (max - min) * random ** ex): Azgaar's `biased`
const biased = (random: Random, min: number, max: number, ex: number) => Math.round(min + (max - min) * random() ** ex);

class CulturesGenerator {
  generate(w: World, random: Random): void {
    const { pack, options } = w;
    const cells = pack.cells;
    const n = cells.i.length;
    const cultureIds = new Uint16Array(n); // cell cultures

    const set = options.cultures.set;
    let count = Math.min(options.cultures.limit, CULTURE_SETS[set]?.max ?? 0);
    const populated: number[] = [];
    for (let i = 0; i < n; i++) if (cells.s[i]) populated.push(i); // populated cells

    if (populated.length < count * 25) {
      count = Math.ceil(populated.length / 25); // a tiny land still gets a culture
      if (!count) {
        // the climate is too harsh for people: no cultures
        pack.cultures = [{ name: "Wildlands", i: 0, base: "english", shield: "round", type: DEFAULT_CULTURE_TYPE }];
        cells.culture = cultureIds;
        return;
      }
    }

    const selectCultures = (culturesNumber: number): Culture[] => {
      const defaultCultures = getDefault(w, random, set, culturesNumber);
      const cultures: Culture[] = [];

      if (culturesNumber === defaultCultures.length) return defaultCultures as unknown as Culture[];
      if (defaultCultures.every((d) => d.odd === 1)) return defaultCultures.splice(0, culturesNumber) as unknown as Culture[];

      while (cultures.length < culturesNumber && defaultCultures.length > 0) {
        let culture: (typeof defaultCultures)[number];
        let rnd: number;
        let i = 0; // attempts for this pick
        do {
          rnd = rand(random, defaultCultures.length - 1);
          culture = defaultCultures[rnd];
          i++;
        } while (i < 200 && !P(random, culture.odd));
        cultures.push(culture as unknown as Culture);
        defaultCultures.splice(rnd, 1);
      }
      return cultures;
    };

    const cultures = selectCultures(count) as (Culture & { odd?: number; sort?: (i: number) => number })[];
    const centers: [number, number][] = [];
    const codes: string[] = [];
    const isNear = (x: number, y: number, radius: number) => centers.some(([cx, cy]) => (cx - x) ** 2 + (cy - y) ** 2 < radius ** 2);

    const placeCenter = (sortingFn: (i: number) => number) => {
      let spacing = (options.width + options.height) / 2 / count;
      const MAX_ATTEMPTS = 100;

      const score = new Float64Array(n);
      for (const i of populated) score[i] = sortingFn(i);
      const sorted = [...populated].sort((a, b) => score[b] - score[a]);
      const max = Math.floor(sorted.length / 2);

      let cellId = 0;
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        cellId = sorted[biased(random, 0, max, 5)];
        spacing *= 0.9;
        if (!cultureIds[cellId] && !isNear(cells.p[cellId][0], cells.p[cellId][1], spacing)) break;
      }

      return cellId;
    };

    // set culture type based on culture center position
    const defineCultureType = (i: number): CultureType => {
      if (cells.h[i] < 70 && [1, 2, 4].includes(cells.biome[i])) return "Nomadic"; // high penalty in forest biomes and near coastline
      if (cells.h[i] > 50) return "Highland"; // no penalty for hills and mountains, high for other elevations
      const f = cells.t[i] === 1 ? pack.features[cells.f[cells.haven[i]]] : null; // opposite feature, coastal cells only
      if (f?.type === "lake" && f.cells > 5) return "Lake"; // low water cross penalty and high for growth not along coastline
      if (
        (cells.harbor[i] && f?.type !== "lake" && P(random, 0.1)) ||
        (cells.harbor[i] === 1 && P(random, 0.6)) ||
        (pack.features[cells.f[i]].subtype === "isle" && P(random, 0.4))
      )
        return "Naval"; // low water cross penalty and high for non-along-coastline growth
      if (cells.r[i] && cells.fl[i] > 100) return "River"; // no River cross penalty, penalty for non-River growth
      if (cells.t[i] > 2 && [3, 7, 8, 9, 10, 12].includes(cells.biome[i])) return "Hunting"; // high penalty in non-native biomes
      return DEFAULT_CULTURE_TYPE;
    };

    const defineCultureExpansionism = (type: CultureType) => {
      let base = 1; // Generic
      if (type === "Lake") base = 0.8;
      else if (type === "Naval") base = 1.5;
      else if (type === "River") base = 0.9;
      else if (type === "Nomadic") base = 1.5;
      else if (type === "Hunting") base = 0.7;
      else if (type === "Highland") base = 1.2;
      return rn(((random() * options.cultures.sizeVariety) / 2 + 1) * base, 1);
    };

    cultures.forEach((c, i) => {
      const newId = i + 1;
      const sortingFn = c.sort ? c.sort : (i: number) => cells.s[i];
      const center = placeCenter(sortingFn);

      centers.push(cells.p[center]);
      c.center = center;
      c.i = newId;
      delete c.odd;
      delete c.sort;
      c.type = defineCultureType(center);
      c.expansionism = defineCultureExpansionism(c.type);
      c.origins = [0];
      if (c.name) {
        c.development ??= DEFAULT_DEVELOPMENT;
        c.code = abbreviate(c.name, codes);
        codes.push(c.code);
      }
      cultureIds[center] = newId;
    });

    cells.culture = cultureIds;

    // the first culture with id 0 is for wildlands
    cultures.unshift({ name: "Wildlands", i: 0, base: "english", origins: [null], shield: "round", type: DEFAULT_CULTURE_TYPE });
    pack.cultures = cultures;
  }

  /** Name the cultures drawn without a name */
  defineNames(w: World, names: NamesGenerator): void {
    const { cultures } = w.pack;
    const codes = cultures.flatMap((culture) => culture.code ?? []);
    const taken = new Set(cultures.map(({ name }) => name));
    for (const culture of cultures) {
      if (culture.name) continue;
      culture.name = names.getPeople(culture.base, taken);
      taken.add(culture.name);
      culture.development ??= getNameDevelopment(culture.name);
      culture.code = abbreviate(culture.name, codes);
      codes.push(culture.code);
    }
  }

  expand(w: World): void {
    const { pack, options } = w;
    const { cells, cultures } = pack;
    const biomes = getDefaultBiomes();
    const n = cells.i.length;

    const queue = new PriorityQueue<{ cellId: number; cultureId: number; priority: number }>();
    const cost: number[] = [];

    const growthRate = options.cultures.growthRate;
    const maxExpansionCost = n * 0.6 * growthRate; // limit cost for culture growth

    cells.culture = new Uint16Array(n);

    for (const culture of cultures) {
      if (!culture.i) continue;
      queue.push({ cellId: culture.center as number, cultureId: culture.i, priority: 0 }, 0);
    }

    const getBiomeCost = (c: number, biome: number, type: string) => {
      if (cells.biome[cultures[c].center as number] === biome) return 10; // tiny penalty for native biome
      if (type === "Hunting") return biomes[biome].cost * 5; // non-native biome penalty for hunters
      if (type === "Nomadic" && biome > 4 && biome < 10) return biomes[biome].cost * 10; // forest biome penalty for nomads
      return biomes[biome].cost * 2; // general non-native biome penalty
    };

    const getHeightCost = (i: number, h: number, type: string) => {
      const f = pack.features[cells.f[i]],
        a = cells.area[i];
      if (type === "Lake" && f.type === "lake") return 10; // no lake crossing penalty for Lake cultures
      if (type === "Naval" && h < 20) return a * 2; // low sea/lake crossing penalty for Naval cultures
      if (type === "Nomadic" && h < 20) return a * 50; // giant sea/lake crossing penalty for Nomads
      if (h < 20) return a * 6; // general sea/lake crossing penalty
      if (type === "Highland" && h < 44) return 3000; // giant penalty for highlanders on lowlands
      if (type === "Highland" && h < 62) return 200; // giant penalty for highlanders on lowhills
      if (type === "Highland") return 0; // no penalty for highlanders on highlands
      if (h >= 67) return 200; // general mountains crossing penalty
      if (h >= 44) return 30; // general hills crossing penalty
      return 0;
    };

    while (queue.length) {
      const { cellId, priority, cultureId } = queue.pop();
      const { type, expansionism } = cultures[cultureId];
      const sourceBiome = cells.biome[cellId];

      cells.c[cellId].forEach((neibCellId) => {
        const targetBiome = cells.biome[neibCellId];
        const biomeCost = getBiomeCost(cultureId, targetBiome, type);
        const biomeChangeCost = sourceBiome === targetBiome ? 0 : 20; // penalty on biome change
        const heightCost = getHeightCost(neibCellId, cells.h[neibCellId], type);
        const riverCost = getRiverCost(w, cells.r[neibCellId], neibCellId, type);
        const typeCost = getTypeCost(cells.t[neibCellId], type);
        const cellCost = (biomeCost + biomeChangeCost + heightCost + riverCost + typeCost) / (expansionism as number);
        const totalCost = priority + cellCost;

        if (totalCost > maxExpansionCost) return;

        if (!cost[neibCellId] || totalCost < cost[neibCellId]) {
          if (cells.pop[neibCellId] > 0) cells.culture[neibCellId] = cultureId; // assign culture to populated cell
          cost[neibCellId] = totalCost;
          queue.push({ cellId: neibCellId, cultureId, priority: totalCost }, totalCost);
        }
      });
    }
  }
}

export const Cultures = new CulturesGenerator();

/** Expansion cost of crossing a cell's river, for cultures and states of the culture type */
export function getRiverCost(w: World, riverId: number, cellId: number, type: string): number {
  if (type === "River") return riverId ? 0 : 100; // penalty for river cultures
  if (!riverId) return 0; // no penalty for others if there is no river
  return minmax(w.pack.cells.fl[cellId] / 10, 20, 100); // river penalty from 20 to 100 based on flux
}

/** Expansion cost of a cell by its distance to water, for cultures and states of the culture type */
export function getTypeCost(t: number, type: string): number {
  if (t === 1) return type === "Naval" || type === "Lake" ? 0 : type === "Nomadic" ? 60 : 20; // penalty for coastline
  if (t === 2) return type === "Naval" || type === "Nomadic" ? 30 : 0; // low penalty for land level 2 for Navals and nomads
  if (t !== -1) return type === "Naval" || type === "Lake" ? 100 : 0; // penalty for mainland for navals
  return 0;
}
