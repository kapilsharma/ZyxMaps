// World generation adapted from Azgaar's Fantasy Map Generator (ADR 0009; notice in THIRD-PARTY-NOTICES.md).
// This file is ours: it joins the adapted steps and chooses the world type.
// So far: the grid and the heightmap with all of Azgaar's world types (#3); the physical steps (#4):
// features and lakes, the map's place on the globe, temperature, precipitation, the packed graph, rivers
// and biomes; the people (#5): population, cultures, and names of cultures, rivers, lakes and islands; and the
// political steps (#6): towns, states and provinces; and (#7) roads, trails and sea routes, development, religions
// and markers. adapter.ts hands the world to the engine.
import { randomFor } from "../random.ts";
import { Grid, type GridGraph } from "./grid.ts";
import { HeightmapGenerator } from "./heightmap.ts";
import { heightmapTemplates } from "./templates.ts";
import { rw } from "./utils.ts";
import type { World, WorldGrid } from "./context.ts";
import { Features } from "./features.ts";
import { Coordinates, Precipitation, Temperature, randomClimate } from "./climate.ts";
import { Pack } from "./pack.ts";
import { Rivers } from "./rivers.ts";
import { Biomes } from "./biomes.ts";
import { Population } from "./population.ts";
import { Cultures } from "./cultures.ts";
import { CULTURE_SETS } from "./culture-sets.ts";
import { NamesGenerator } from "./names.ts";
import { Toponyms } from "./toponyms.ts";
import { gauss, rn } from "./utils.ts";
import type { Random } from "../random.ts";
import { Burgs } from "./burgs.ts";
import { States } from "./states.ts";
import { Provinces } from "./provinces.ts";
import { Routes } from "./routes.ts";
import { Development } from "./development.ts";
import { Religions } from "./religions.ts";
import { Markers } from "./markers.ts";
import { assignColors } from "./colors.ts";
import { Relief } from "./relief.ts";
import { toEngine, type EngineWorld } from "./adapter.ts";
import { applySettings, worldLines, type WorldSettings } from "./settings.ts";
export { readWorldSettings, type WorldSettings } from "./settings.ts";

export { heightmapTemplates } from "./templates.ts";

/** The world types (Azgaar's heightmap templates), by id. */
export const WORLD_TYPES = Object.keys(heightmapTemplates);

/**
 * The world type for a seed: `type` when it is one of WORLD_TYPES, else one picked at random with
 * Azgaar's weights (a high island about 19 times in 100, an atoll about once).
 */
export function worldTypeFor(seed: number, type?: string): string {
  if (type && type in heightmapTemplates) return type;
  const weights: Record<string, number> = {};
  for (const [id, t] of Object.entries(heightmapTemplates)) weights[id] = t.probability || 0;
  return rw(randomFor(seed, "world-type"), weights);
}

export interface WorldHeights {
  grid: GridGraph;
  /** heights per grid cell, 0–100 (sea below 20) */
  heights: Uint8Array;
  /** the world type used */
  type: string;
}

/** The grid and heightmap of a world: Azgaar's steps "grid" and "heightmap". */
export function worldHeights(width: number, height: number, cells: number, seed: number, type?: string): WorldHeights {
  const grid = Grid.generate(randomFor(seed, "grid"), { width, height, points: cells });
  const chosen = worldTypeFor(seed, type);
  const heights = HeightmapGenerator.fromTemplate(grid, chosen, cells, randomFor(seed, "heightmap"));
  grid.cells.h = heights;
  return { grid, heights, type: chosen };
}

/**
 * Azgaar's rolls of the culture options (options-model.ts `randomize` and `capCultures`): about 12 cultures,
 * from a set chosen by its weight, and how unequal and how far-spreading they are.
 */
export function cultureOptions(random: Random): WorldOptionsCultures {
  const sizeVariety = gauss(random, 4, 2, 0, 10, 1);
  const growthRate = rn(1 + random(), 1);
  let limit = gauss(random, 12, 3, 5, 30);
  const set = rw(random, Object.fromEntries(Object.entries(CULTURE_SETS).map(([id, s]) => [id, s.probability])));
  const max = CULTURE_SETS[set]?.max;
  if (max && limit > max) limit = max;
  return { limit, set, sizeVariety, growthRate };
}
type WorldOptionsCultures = World["options"]["cultures"];

/**
 * Azgaar's rolls of the political options (options-model.ts `randomize`): about 18 states, provinces for about a
 * fifth of the towns, and Azgaar's automatic number of towns. States grow as unequally and as far as cultures do:
 * one setting drives both in Azgaar's panel.
 */
export function politicalOptions(random: Random, cultures: WorldOptionsCultures): Pick<World["options"], "states" | "provinces" | "burgs" | "religions"> {
  return {
    states: { limit: gauss(random, 18, 5, 2, 30), sizeVariety: cultures.sizeVariety, growthRate: cultures.growthRate },
    provinces: { ratio: gauss(random, 20, 10, 20, 100) },
    burgs: { limit: 0 },
    religions: { limit: gauss(random, 6, 3, 2, 10) },
  };
}

/**
 * A whole world, in the order of Azgaar's generation pipeline (generation-pipeline.ts): grid,
 * heightmap, markupGrid, depressionLakes, nearSeaLakes, mapSize, temperatures, precipitation, regraph
 * (the packed graph), markupPack, rivers, biomes, featureGroups, rankCells, cultures, culturesExpand,
 * cultureNames, riversSpecify (with river names), featureNames, burgs (capitals named), states, burgsSpecify
 * (with the other towns' names), stateStatistics, stateForms, provinces — with routes, development and religions
 * before burgsSpecify and route names after it — and markers. Each step has its own
 * seeded random function (ADR 0005).
 */
export function generateWorld(width: number, height: number, cells: number, seed: number, typeOrSettings?: string | WorldSettings): { world: World; type: string; engine: EngineWorld; settings: Record<string, string> } {
  const settings: WorldSettings = typeof typeOrSettings === "string" ? { type: typeOrSettings } : typeOrSettings ?? {};
  const { grid, type: template } = worldHeights(width, height, cells, seed, settings.type);
  const random = (step: string) => randomFor(seed, step);
  const n = grid.cells.i.length;
  const wgrid = grid as WorldGrid;
  wgrid.cells.t = new Int8Array(n); wgrid.cells.f = new Uint16Array(n); wgrid.cells.temp = new Int8Array(n); wgrid.cells.prec = new Uint8Array(n);
  wgrid.features = [];
  const peoples = cultureOptions(random("culture-options"));
  const w: World = {
    options: {
      seed, width, height, points: cells, template,
      geography: { mapSize: 100, latitude: 50, longitude: 50, coordinates: { latT: 180, latN: 90, latS: -90, lonT: 320, lonW: -160, lonE: 160 } },
      climate: randomClimate(random("climate")),
      heightExponent: 2, lakeElevationLimit: 20, resolveDepressionsSteps: 250,
      cultures: peoples, ...politicalOptions(random("political-options"), peoples),
    },
    grid: wgrid,
    pack: { cells: undefined as never, vertices: { p: [], v: [], c: [] }, features: [], rivers: [], cultures: [], burgs: [], states: [], provinces: [], routes: [], religions: [], markers: [] },
    random,
  };
  applySettings(w.options, settings); // the map's world: lines over Azgaar's rolls (ADR 0010)
  Features.markupGrid(w);
  Grid.addDeepDepressionLakes(w);
  Grid.openNearSeaLakes(w);
  Coordinates.generate(w, random("coordinates"));
  if (settings.globe) { // a globe the world: section sets
    [w.options.geography.mapSize, w.options.geography.latitude, w.options.geography.longitude] = settings.globe;
    Coordinates.calculate(w.options);
  }
  Temperature.generate(w);
  Precipitation.generate(w, random("precipitation"));
  Pack.generate(w);
  Features.markupPack(w);
  Rivers.generate(w, true);
  Biomes.define(w);
  Features.defineGroups(w);
  Population.rankCells(w);
  Cultures.generate(w, random("cultures"));
  Cultures.expand(w);
  Cultures.defineNames(w, new NamesGenerator(random("culture-names")));
  Rivers.specify(w, random("rivers"));
  Toponyms.nameRivers(w);
  Toponyms.defineNames(w);
  Burgs.generate(w, random("burgs"));
  Toponyms.nameBurgs(w, (burg) => Boolean(burg.capital)); // states are named after capitals
  States.generate(w, random("states"));
  Routes.generate(w);
  Development.generate(w);
  Religions.generate(w, random("religions"));
  Burgs.specify(w, random("burgs-specify"));
  Toponyms.nameBurgs(w);
  Routes.defineNames(w, random("route-names"));
  States.collectStatistics(w);
  States.defineStateForms(w, random("state-forms"));
  Provinces.generate(w, random("provinces"));
  Markers.generate(w, random("markers"));
  assignColors(w, random("colors")); // drawing (#9): on a sequence of their own, last
  const relief = Relief.generate(w, random("relief")); // mountain and hill icons (#9)
  return { world: w, type: template, engine: { ...toEngine(w), relief }, settings: worldLines(w.options) };
}
