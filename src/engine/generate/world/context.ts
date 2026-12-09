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
  /** how many cultures, from which set, how unequal in size and how far they spread */
  cultures: { limit: number; set: string; sizeVariety: number; growthRate: number };
  /** how many states, how unequal and how far they spread; the share of towns that head a province */
  states: { limit: number; sizeVariety: number; growthRate: number };
  provinces: { ratio: number };
  /** towns asked for; 0 is Azgaar's automatic number (AUTO_BURG_LIMIT) */
  burgs: { limit: number };
  /** organized religions and cults asked for (folk religions come one per culture) */
  religions: { limit: number };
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
  /** set by Toponyms.defineNames */
  name?: string;
}

export type CultureType = "Generic" | "Hunting" | "Highland" | "River" | "Lake" | "Naval" | "Nomadic";

/** A culture (Azgaar's cultures-generator.ts `Culture`, the fields generation sets). Culture 0 is the wildlands. */
export interface Culture {
  i: number;
  name: string;
  /** name base id */
  base: string;
  type: CultureType;
  center?: number;
  code?: string;
  expansionism?: number;
  origins?: (number | null)[];
  development?: number;
  ancestry?: string;
  shield?: string;
  color?: string;
}

/** A town (Azgaar's burgs-generator.ts `Burg`, the fields generation sets) */
export interface Burg {
  i: number;
  cell: number;
  x: number;
  y: number;
  state?: number;
  culture?: number;
  name?: string;
  feature?: number;
  capital?: number;
  /** the water feature it trades on, for a port */
  port?: number;
  /** in thousands of people */
  population?: number;
  type?: CultureType;
  citadel?: number;
  plaza?: number;
  walls?: number;
  shanty?: number;
  temple?: number;
  /** capital, city, fort, monastery, caravanserai, trading_post, village, hamlet or town */
  group?: string;
}

/** A state (Azgaar's states-generator.ts `State`, the fields generation sets). State 0 is the neutral lands. */
export interface State {
  i: number;
  name: string;
  expansionism: number;
  capital: number;
  type: string;
  center: number;
  culture: number;
  neighbors?: number[];
  cells?: number;
  area?: number;
  burgs?: number;
  rural?: number;
  urban?: number;
  form?: string;
  formName?: string;
  fullName?: string;
  provinces?: number[];
  color?: string;
}

/** A province (Azgaar's provinces-generator.ts `Province`, the fields generation sets) */
export interface Province {
  i: number;
  state: number;
  center: number;
  burg: number;
  name: string;
  formName: string;
  fullName: string;
  color?: string;
}

/** A road, trail or sea route (Azgaar's routes-generator.ts `Route`) */
export interface Route {
  i: number;
  name?: string;
  /** roads, trails or searoutes */
  group: string;
  feature: number;
  /** [x, y, cell] */
  points: number[][];
  cells?: number[];
  merged?: boolean;
}

/** A religion (Azgaar's religions-generator.ts `Religion`, the fields generation sets) */
export interface Religion {
  i: number;
  name: string;
  type: "Folk" | "Organized" | "Cult" | "Heresy";
  form: string;
  culture: number;
  center: number;
  deity: string | null;
  expansion: string;
  expansionism: number;
  code?: string;
  origins?: number[] | null;
  removed?: boolean;
  color?: string;
}

/** A marker (Azgaar's markers-generator.ts `Marker`, the fields generation sets) */
export interface Marker {
  i: number;
  type: string;
  icon: string;
  x: number;
  y: number;
  cell: number;
  name: string;
  note?: string;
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
  /** set by Toponyms.nameRivers */
  name?: string;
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
  /** suitability for people (Population.rankCells) */
  s: Int16Array;
  /** rural population, in points */
  pop: Float32Array;
  /** culture id; 0 is the wildlands */
  culture: Uint16Array;
  /** burg id; 0 for none */
  burg: Uint16Array;
  /** state id; 0 is the neutral lands */
  state: Uint16Array;
  /** province id; 0 for none */
  province: Uint16Array;
  /** how developed its people are, 0 (none) to 100 (Azgaar's development-generator.ts) */
  development: Uint8Array;
  /** religion id; 0 for none */
  religion: Uint16Array;
}

export interface PackedGraph {
  cells: PackCells;
  vertices: Vertices;
  features: Feature[];
  rivers: River[];
  cultures: Culture[];
  /** burg 0 is a placeholder, as in Azgaar */
  burgs: Burg[];
  /** state 0 is the neutral lands */
  states: State[];
  /** province 0 is a placeholder */
  provinces: Province[];
  routes: Route[];
  /** religion 0 is "No religion" */
  religions: Religion[];
  markers: Marker[];
}

export interface World {
  options: WorldOptions;
  grid: WorldGrid;
  pack: PackedGraph;
  /** the seeded random function of a step (ADR 0005): never Math.random */
  random: (step: string) => Random;
}
