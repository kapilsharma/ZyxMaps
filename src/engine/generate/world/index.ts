// World generation adapted from Azgaar's Fantasy Map Generator (ADR 0009; notice in THIRD-PARTY-NOTICES.md).
// This file is ours: it joins the adapted steps and chooses the world type.
// So far: the grid and the heightmap with all of Azgaar's world types (#3); the physical steps (#4):
// features and lakes, the map's place on the globe, temperature, precipitation, the packed graph, rivers
// and biomes. Cultures, settlements, states, roads and names are still the engine's own (pipeline.ts)
// until their adapted versions replace them (#5–#7); adapter.ts hands the physical world to them.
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
import { toEngine, type EngineWorld } from "./adapter.ts";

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
 * A whole physical world, in the order of Azgaar's generation pipeline (generation-pipeline.ts): grid,
 * heightmap, markupGrid, depressionLakes, nearSeaLakes, mapSize, temperatures, precipitation, regraph
 * (the packed graph), markupPack, rivers, biomes, featureGroups, riversSpecify. Each step has its own
 * seeded random function (ADR 0005).
 */
export function generateWorld(width: number, height: number, cells: number, seed: number, type?: string): { world: World; type: string; engine: EngineWorld } {
  const { grid, type: template } = worldHeights(width, height, cells, seed, type);
  const random = (step: string) => randomFor(seed, step);
  const n = grid.cells.i.length;
  const wgrid = grid as WorldGrid;
  wgrid.cells.t = new Int8Array(n); wgrid.cells.f = new Uint16Array(n); wgrid.cells.temp = new Int8Array(n); wgrid.cells.prec = new Uint8Array(n);
  wgrid.features = [];
  const w: World = {
    options: {
      seed, width, height, points: cells, template,
      geography: { mapSize: 100, latitude: 50, longitude: 50, coordinates: { latT: 180, latN: 90, latS: -90, lonT: 320, lonW: -160, lonE: 160 } },
      climate: randomClimate(random("climate")),
      heightExponent: 2, lakeElevationLimit: 20, resolveDepressionsSteps: 250,
    },
    grid: wgrid,
    pack: { cells: undefined as never, vertices: { p: [], v: [], c: [] }, features: [], rivers: [] },
    random,
  };
  Features.markupGrid(w);
  Grid.addDeepDepressionLakes(w);
  Grid.openNearSeaLakes(w);
  Coordinates.generate(w, random("coordinates"));
  Temperature.generate(w);
  Precipitation.generate(w, random("precipitation"));
  Pack.generate(w);
  Features.markupPack(w);
  Rivers.generate(w, true);
  Biomes.define(w);
  Features.defineGroups(w);
  Rivers.specify(w, random("rivers"));
  return { world: w, type: template, engine: toEngine(w) };
}
