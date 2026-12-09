// The world being generated: what Azgaar's Fantasy Map Generator keeps in its globals `grid`, `pack` and
// `options` (ADR 0009). Each adapted step takes it as an argument instead. The types follow Azgaar's
// src/types/grid-graph.ts, src/types/packed-graph.ts and src/model/options/options-schema.ts (MIT;
// notice in THIRD-PARTY-NOTICES.md), reduced to the fields the adapted steps use.
import type { Random } from "../random.ts";
import type { GridGraph } from "./grid.ts";
import type { Cells, Vertices } from "./voronoi.ts";
import type { Point } from "./utils.ts";

export interface Coordinates { latT: number; latN: number; latS: number; lonT: number; lonW: number; lonE: number }

export interface WorldOptions {
  seed: number;
  width: number;
  height: number;
  /** cells asked for (Azgaar's "points"); blob and line powers and river widths depend on it */
  points: number;
  /** the world type: one of Azgaar's heightmap templates */
  template: string;
  geography: { mapSize: number; latitude: number; longitude: number; coordinates: Coordinates };
  climate: { temperature: { equator: number; northPole: number; southPole: number }; precipitation: number; winds: number[] };
  /** height units: exponent for the height-to-metres curve */
  heightExponent: number;
  lakeElevationLimit: number;
  resolveDepressionsSteps: number;
}

export type FeatureType = "ocean" | "lake" | "island";

export interface GridFeature { i: number; land: boolean; border: boolean; type: FeatureType }

/** A pack feature: an ocean, a lake or an island (Azgaar's features-generator.ts `Feature`). */
export interface Feature {
  i: number;
  type: FeatureType;
  land: boolean;
  border: boolean;
  cells: number;
  firstCell: number;
  vertices: number[];
  area: number;
  shoreline: number[];
  height: number;
  subtype: string;
  group: string;
  temp: number;
  flux: number;
  evaporation: number;
  inlets?: number[];
  outlet?: number;
  river?: number;
  enteringFlux?: number;
  closed?: boolean;
  outCell?: number;
}

export interface River {
  i: number;
  source: number;
  mouth: number;
  parent: number;
  basin: number;
  length: number;
  discharge: number;
  width: number;
  widthFactor: number;
  sourceWidth: number;
  type: string;
  group: string;
  cells: number[];
  points?: Point[];
}

/** The grid with the fields the physical steps add to it. */
export interface WorldGrid extends GridGraph {
  cells: GridGraph["cells"] & { t: Int8Array; f: Uint16Array; temp: Int8Array; prec: Uint8Array };
  features: GridFeature[];
}

export interface PackCells extends Cells {
  p: Point[];
  /** the grid cell each pack cell comes from */
  g: Uint32Array;
  h: Uint8Array;
  area: Uint16Array;
  t: Int8Array;
  f: Uint16Array;
  haven: Uint32Array;
  harbor: Uint8Array;
  fl: Uint16Array;
  r: Uint16Array;
  conf: Uint16Array;
  biome: Uint8Array;
}

export interface PackedGraph {
  cells: PackCells;
  vertices: Vertices;
  features: Feature[];
  rivers: River[];
}

export interface World {
  options: WorldOptions;
  grid: WorldGrid;
  pack: PackedGraph;
  /** the seeded random function of a step (ADR 0005): never Math.random */
  random: (step: string) => Random;
}
