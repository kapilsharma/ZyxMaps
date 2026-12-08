// World generation adapted from Azgaar's Fantasy Map Generator (ADR 0009; notice in THIRD-PARTY-NOTICES.md).
// This file is ours: it joins the adapted steps and chooses the world type.
// So far (issue #3): the grid and the heightmap, with all of Azgaar's world types. The steps after the
// heightmap (coasts, climate, rivers, biomes, cultures, settlements, roads) are still the engine's own
// (pipeline.ts) until their adapted versions replace them (#4–#7).
import { randomFor } from "../random.ts";
import { Grid, type GridGraph } from "./grid.ts";
import { HeightmapGenerator } from "./heightmap.ts";
import { heightmapTemplates } from "./templates.ts";
import { rw } from "./utils.ts";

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
