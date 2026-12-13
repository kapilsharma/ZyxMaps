// Adapted from Azgaar's Fantasy Map Generator: src/model/economy/routes-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate` with its helpers (Urquhart edges between burgs, least-cost land and water
// paths, segments, merging, sharp-angle smoothing, river runs for sea routes), `buildLinks`, `getConnectivityRate`,
// `hasRoad`, `isCrossroad`, `getRoute`, `generateName` and the name data; `findPath` and `restorePath` from
// src/utils/path-utils.ts. The Urquhart graph is after Mike Bostock's https://observablehq.com/@mbostock/urquhart-graph
// (Azgaar's note). Changes (ADR 0009, issue #7): `pack`, `grid` and Math.random come from the World and random
// function passed in; Delaunator is the package we already bundle; FlatQueue is ./utils.ts's PriorityQueue;
// Pack.findCell is a look at the cell and its neighbours. Left out: locked routes, the SVG path, labels, and the
// editing API (add, create, split, join, remove, rename, setGroup).
import Delaunator from "delaunator";
import type { Random } from "../random.ts";
import type { River, Route, World } from "./context.ts";
import { getDefaultBiomes } from "./biomes.ts";
import { getAdjective } from "./names.ts";
import { Rivers } from "./rivers.ts";
import { PriorityQueue, distanceSquared, rn, rw, type Point } from "./utils.ts";

const ROUTES_SHARP_ANGLE = 135;
const ROUTES_VERY_SHARP_ANGLE = 115;

const MIN_PASSABLE_SEA_TEMP = -4;
const RIVER_TYPE_MODIFIER = 1.5;
const ROUTE_TYPE_MODIFIERS: Record<string, number> = {
  "-1": 1, // coastline
  "-2": 1.8, // sea
  "-3": 4, // open sea
  "-4": 6, // ocean
  default: 8 // far ocean
};

// name generator data
const models: Record<string, Record<string, number>> = {
  roads: {
    burg_suffix: 3,
    prefix_suffix: 6,
    the_descriptor_prefix_suffix: 2,
    the_descriptor_burg_suffix: 1
  },
  trails: { burg_suffix: 8, prefix_suffix: 1, the_descriptor_burg_suffix: 1 },
  searoutes: {
    burg_suffix: 4,
    prefix_suffix: 2,
    the_descriptor_prefix_suffix: 1
  }
};

const prefixes: string[] = [
  "King",
  "Queen",
  "Military",
  "Old",
  "New",
  "Ancient",
  "Royal",
  "Imperial",
  "Great",
  "Grand",
  "High",
  "Silver",
  "Dragon",
  "Shadow",
  "Star",
  "Mystic",
  "Whisper",
  "Eagle",
  "Golden",
  "Crystal",
  "Enchanted",
  "Frost",
  "Moon",
  "Sun",
  "Thunder",
  "Phoenix",
  "Sapphire",
  "Celestial",
  "Wandering",
  "Echo",
  "Twilight",
  "Crimson",
  "Serpent",
  "Iron",
  "Forest",
  "Flower",
  "Whispering",
  "Eternal",
  "Frozen",
  "Rain",
  "Luminous",
  "Stardust",
  "Arcane",
  "Glimmering",
  "Jade",
  "Ember",
  "Azure",
  "Gilded",
  "Divine",
  "Shadowed",
  "Cursed",
  "Moonlit",
  "Sable",
  "Everlasting",
  "Amber",
  "Nightshade",
  "Wraith",
  "Scarlet",
  "Platinum",
  "Whirlwind",
  "Obsidian",
  "Ethereal",
  "Ghost",
  "Spike",
  "Dusk",
  "Raven",
  "Spectral",
  "Burning",
  "Verdant",
  "Copper",
  "Velvet",
  "Falcon",
  "Enigma",
  "Glowing",
  "Silvered",
  "Molten",
  "Radiant",
  "Astral",
  "Wild",
  "Flame",
  "Amethyst",
  "Aurora",
  "Shadowy",
  "Solar",
  "Lunar",
  "Whisperwind",
  "Fading",
  "Titan",
  "Dawn",
  "Crystalline",
  "Jeweled",
  "Sylvan",
  "Twisted",
  "Ebon",
  "Thorn",
  "Cerulean",
  "Halcyon",
  "Infernal",
  "Storm",
  "Eldritch",
  "Sapphire",
  "Crimson",
  "Tranquil",
  "Paved"
];

const descriptors = [
  "Great",
  "Shrouded",
  "Sacred",
  "Fabled",
  "Frosty",
  "Winding",
  "Echoing",
  "Serpentine",
  "Breezy",
  "Misty",
  "Rustic",
  "Silent",
  "Cobbled",
  "Cracked",
  "Shaky",
  "Obscure"
];

const suffixes: Record<string, Record<string, number>> = {
  roads: { road: 7, route: 3, way: 2, highway: 1 },
  trails: { trail: 4, path: 1, track: 1, pass: 1 },
  searoutes: { route: 5, lane: 2, passage: 1, "water way": 1 }
};


type RiverEdge = { riverId: number; fromIndex: number };

type RiverRun = {
  startIdx: number; // first route-cell index of the run
  endIdx: number; // last route-cell index of the run (shared with the next run at confluences)
  riverId: number;
  direction: 1 | -1; // +1 if the route runs downstream (source->mouth), -1 if upstream
  firstCanonicalIndexInRiver: number; // river.cells index of the run's source-most cell
};

const PAIR_BASE = 2 ** 21; // above any cell id

/** one number for a directed cell pair; an undefined cell gives NaN, which matches nothing */
function pairKey(from: number, to: number): number {
  return from * PAIR_BASE + to;
}

const BIOMES = getDefaultBiomes();

/** The cheapest path from `start` to a cell `isExit` takes, or null (Azgaar's path-utils `findPath`) */
export function findPath(
  w: World,
  start: number,
  isExit: (id: number, current?: number) => boolean,
  getCost: (current: number, next: number) => number
): number[] | null {
  if (isExit(start)) return null;

  const from: number[] = [];
  const cost: number[] = [];
  const queue = new PriorityQueue<[number, number]>();
  queue.push([start, 0], 0);

  while (queue.length) {
    const [current, currentCost] = queue.pop();
    if (currentCost > cost[current]) continue; // stale entry: a cheaper one was expanded already

    for (const next of w.pack.cells.c[current]) {
      if (isExit(next, current)) {
        from[next] = current;
        return restorePath(next, start, from);
      }

      const nextCost = getCost(current, next);
      if (nextCost === Infinity) continue; // impassable cell
      const totalCost = currentCost + nextCost;

      if (totalCost >= cost[next]) continue; // has cheaper path
      from[next] = current;
      cost[next] = totalCost;
      queue.push([next, totalCost], totalCost);
    }
  }

  return null;
}

function restorePath(exit: number, start: number, from: number[]): number[] {
  const pathCells: number[] = [];
  let current = exit;
  while (current !== start) {
    pathCells.push(current);
    current = from[current];
  }
  pathCells.push(current);
  return pathCells.reverse();
}

class RoutesModule {
  private w!: World;
  private connections = new Set<number>(); // directed cell pairs, see pairKey
  private riverEdges: Map<number, Map<number, RiverEdge>> = new Map();
  private riversById: Map<number, River> = new Map();
  private riverGeometryCache: Map<number, { points: Point[]; anchorIndices: number[] }> = new Map();
  /** cell to the cells it links to by a route, and the route's id */
  private links: Map<number, Map<number, number>> = new Map();

  /** Name the routes that have no name: after the burgs they are named for have theirs */
  defineNames(w: World, random: Random): void {
    this.w = w;
    for (const route of w.pack.routes) route.name ??= this.generateName(route, random);
  }

  generate(w: World) {
    this.w = w;
    this.connections.clear();
    this.buildRiverEdges();
    w.pack.routes = this.createRoutesData([]);
    this.links = this.buildLinks(w.pack.routes);
  }

  private sortBurgsByFeature() {
    const { burgs } = this.w.pack;
    const burgsByFeature: Record<number, typeof burgs> = {};
    const capitalsByFeature: Record<number, typeof burgs> = {};
    const portsByFeature: Record<number, typeof burgs> = {};

    const addBurg = (collection: Record<number, typeof burgs>, feature: number, burg: (typeof burgs)[number]) => {
      if (!collection[feature]) collection[feature] = [];
      collection[feature].push(burg);
    };

    for (const burg of burgs) {
      if (burg.i) {
        const { feature, capital, port } = burg;
        if (feature === undefined) continue;
        addBurg(burgsByFeature, feature, burg);
        if (capital) addBurg(capitalsByFeature, feature, burg);
        if (port) addBurg(portsByFeature, port, burg);
      }
    }

    return { burgsByFeature, capitalsByFeature, portsByFeature };
  }

  // Urquhart graph is obtained by removing the longest edge from each triangle in the Delaunay triangulation
  // this gives us an aproximation of a desired road network, i.e. connections between burgs
  private calculateUrquhartEdges(points: Point[]) {
    if (points.length < 2) return []; // No connection for less than 2 points
    if (points.length === 2) return [[0, 1]]; // Direct connection for exactly two points

    const score = (p0: number, p1: number) => distanceSquared(points[p0], points[p1]);

    const { halfedges, triangles } = Delaunator.from(points);
    const n = triangles.length;

    const removed = new Uint8Array(n);
    const edges: number[][] = [];

    for (let e = 0; e < n; e += 3) {
      const p0 = triangles[e],
        p1 = triangles[e + 1],
        p2 = triangles[e + 2];

      const p01 = score(p0, p1),
        p12 = score(p1, p2),
        p20 = score(p2, p0);

      removed[
        p20 > p01 && p20 > p12
          ? Math.max(e + 2, halfedges[e + 2])
          : p12 > p01 && p12 > p20
            ? Math.max(e + 1, halfedges[e + 1])
            : Math.max(e, halfedges[e])
      ] = 1;
    }

    for (let e = 0; e < n; ++e) {
      if (e > halfedges[e] && !removed[e]) {
        const t0 = triangles[e];
        const t1 = triangles[e % 3 === 2 ? e - 2 : e + 1];
        edges.push([t0, t1]);
      }
    }

    return edges;
  }

  getLandPathCost(current: number, next: number) {
    const { cells } = this.w.pack;
    if (cells.h[next] < 20) return Infinity; // ignore water cells

    const habitability = BIOMES[cells.biome[next]].habitability;
    if (!habitability) return Infinity; // inhabitable cells are not passable (e.g. glacier)

    const distanceCost = distanceSquared(cells.p[current], cells.p[next]);
    const habitabilityModifier = 1 + Math.max(100 - habitability, 0) / 1000; // [1, 1.1];
    const heightModifier = 1 + Math.max(cells.h[next] - 25, 0) / 25; // [1, 4]
    const connectionModifier = this.connections.has(pairKey(current, next)) ? 0.5 : 1;
    const burgModifier = cells.burg[next] ? 1 : 3;

    return distanceCost * habitabilityModifier * heightModifier * connectionModifier * burgModifier;
  }

  getWaterPathCost(current: number, next: number) {
    const { h, r, p, t, g, haven } = this.w.pack.cells;
    const connectionModifier = this.connections.has(pairKey(current, next)) ? 0.5 : 1;

    if (h[next] >= 20) {
      // land cell: only navigable via a river, and only along the actual river course
      if (!Rivers.isNavigable(this.w, next)) return Infinity;
      if (!this.riverEdges.get(current)?.has(next)) return Infinity;
      return distanceSquared(p[current], p[next]) * RIVER_TYPE_MODIFIER * connectionModifier;
    }

    // leaving a land cell into water
    if (h[current] >= 20) {
      if (r[current]) {
        // river-land cell: must follow the river's recorded outlet
        if (!this.riverEdges.get(current)?.has(next)) return Infinity;
      } else {
        // coastal port cell: must leave through its haven, the water cell the burg was shifted towards
        const cellHaven = haven[current];
        if (cellHaven && cellHaven !== next) return Infinity;
      }
    }
    if (this.w.grid.cells.temp[g[next]] < MIN_PASSABLE_SEA_TEMP) return Infinity;

    const distanceCost = distanceSquared(p[current], p[next]);
    const typeModifier = ROUTE_TYPE_MODIFIERS[t[next]] || ROUTE_TYPE_MODIFIERS.default;
    return distanceCost * typeModifier * connectionModifier;
  }

  private getRouteSegments(pathCells: number[]) {
    const segments: number[][] = [];
    let segment: number[] = [];

    for (let i = 0; i < pathCells.length; i++) {
      const cellId = pathCells[i];
      const nextCellId = pathCells[i + 1];
      const isConnected = this.connections.has(pairKey(cellId, nextCellId)) || this.connections.has(pairKey(nextCellId, cellId));

      if (isConnected) {
        if (segment.length) {
          // segment stepped into existing segment
          segment.push(pathCells[i]);
          segments.push(segment);
          segment = [];
        }
        continue;
      }

      segment.push(pathCells[i]);
    }

    if (segment.length > 1) segments.push(segment);

    return segments;
  }

  /** A water route may only reach its destination cell from a legitimate approach */
  private createWaterExitCheck(exit: number) {
    return (next: number, current?: number) => {
      if (next !== exit) return false;
      if (current === undefined) return true;
      // river port: approach along the river course
      if (this.riverEdges.get(current)?.has(next)) return true;
      // coastal port: approach only over water, through the haven the burg was shifted towards
      if (this.w.pack.cells.h[current] >= 20) return false;
      const haven = this.w.pack.cells.haven[exit];
      return !haven || current === haven;
    };
  }

  private findPathSegments({ isWater, start, exit }: { isWater: boolean; start: number; exit: number }) {
    const getCost = isWater ? this.getWaterPathCost.bind(this) : this.getLandPathCost.bind(this);
    const isExit = isWater ? this.createWaterExitCheck(exit) : (next: number) => next === exit;
    const pathCells = findPath(this.w, start, isExit, getCost);
    if (!pathCells) return [];
    return this.getRouteSegments(pathCells);
  }

  private generateMainRoads() {
    const { capitalsByFeature } = this.sortBurgsByFeature();
    const mainRoads: Route[] = [];

    for (const [key, featureCapitals] of Object.entries(capitalsByFeature)) {
      const points = featureCapitals.map((burg) => [burg.x, burg.y] as Point);
      const urquhartEdges = this.calculateUrquhartEdges(points);
      urquhartEdges.forEach(([fromId, toId]) => {
        const start = featureCapitals[fromId].cell;
        const exit = featureCapitals[toId].cell;

        const segments = this.findPathSegments({ isWater: false, start, exit });
        for (const segment of segments) {
          this.addConnections(segment);
          mainRoads.push({ feature: Number(key), cells: segment } as Route);
        }
      });
    }

    return mainRoads;
  }

  private addConnections(segment: number[]) {
    for (let i = 0; i < segment.length; i++) {
      const cellId = segment[i];
      const nextCellId = segment[i + 1];
      if (nextCellId !== undefined) {
        this.connections.add(pairKey(cellId, nextCellId));
        this.connections.add(pairKey(nextCellId, cellId));
      }
    }
  }

  private generateTrails() {
    const { burgsByFeature } = this.sortBurgsByFeature();
    const trails: Route[] = [];

    for (const [key, featureBurgs] of Object.entries(burgsByFeature)) {
      const points = featureBurgs.map((burg) => [burg.x, burg.y] as Point);
      const urquhartEdges = this.calculateUrquhartEdges(points);
      urquhartEdges.forEach(([fromId, toId]) => {
        const start = featureBurgs[fromId].cell;
        const exit = featureBurgs[toId].cell;

        const segments = this.findPathSegments({ isWater: false, start, exit });
        for (const segment of segments) {
          this.addConnections(segment);
          trails.push({ feature: Number(key), cells: segment } as Route);
        }
      });
    }

    return trails;
  }

  private generateSeaRoutes() {
    const { portsByFeature } = this.sortBurgsByFeature();
    const seaRoutes: Route[] = [];

    for (const [featureId, featurePorts] of Object.entries(portsByFeature)) {
      const points = featurePorts.map((burg) => [burg.x, burg.y] as Point);
      const urquhartEdges = this.calculateUrquhartEdges(points);

      urquhartEdges.forEach(([fromId, toId]) => {
        const start = featurePorts[fromId].cell;
        const exit = featurePorts[toId].cell;
        const segments = this.findPathSegments({ isWater: true, start, exit });
        for (const segment of segments) {
          this.addConnections(segment);
          seaRoutes.push({ feature: Number(featureId), cells: segment } as Route);
        }
      });
    }

    return seaRoutes;
  }

  private preparePointsArray(): Point[] {
    return this.w.pack.cells.p.map((_point, cellId) => this.getCellAnchor(cellId));
  }

  /** The point a route passes through in a cell: the burg's position at a port, the cell centre otherwise */
  private getCellAnchor(cellId: number): Point {
    const { cells, burgs } = this.w.pack;
    const burgId = cells.burg[cellId];
    if (burgId) return [burgs[burgId].x, burgs[burgId].y];
    const [x, y] = cells.p[cellId];
    return [x, y];
  }

  // Group consecutive route cells that follow a single river in one direction into maximal runs.
  // A run ends at a confluence (riverId change) or when the route leaves the river course; the
  // confluence cell is shared as the last cell of one run and the first of the next.
  private findRiverRuns(cells: number[]): RiverRun[] {
    const runs: RiverRun[] = [];

    let k = 0;
    while (k < cells.length - 1) {
      const edge = this.riverEdges.get(cells[k])?.get(cells[k + 1]);
      const reverseEdge = edge ? this.riverEdges.get(cells[k + 1])?.get(cells[k]) : undefined;
      if (!edge || !reverseEdge) {
        k++;
        continue;
      }

      const direction: 1 | -1 = reverseEdge.fromIndex === edge.fromIndex + 1 ? 1 : -1;
      const { riverId } = edge;
      let endIdx = k + 1;
      let prevToIndex = reverseEdge.fromIndex;

      // Extend the run while each step stays on the same river, contiguous and same-direction.
      while (endIdx + 1 < cells.length) {
        const ahead = this.riverEdges.get(cells[endIdx])?.get(cells[endIdx + 1]);
        if (!ahead || ahead.riverId !== riverId || ahead.fromIndex !== prevToIndex) break;
        const aheadReverse = this.riverEdges.get(cells[endIdx + 1])?.get(cells[endIdx]);
        if (!aheadReverse || aheadReverse.fromIndex - ahead.fromIndex !== direction) break;
        prevToIndex = aheadReverse.fromIndex;
        endIdx++;
      }

      const firstCanonicalIndexInRiver = direction === 1 ? edge.fromIndex : prevToIndex;
      runs.push({ startIdx: k, endIdx, riverId, direction, firstCanonicalIndexInRiver });
      k = endIdx;
    }

    return runs;
  }

  private getRiverGeometry(river: River): { points: Point[]; anchorIndices: number[] } {
    const cached = this.riverGeometryCache.get(river.i);
    if (cached) return cached;

    const geometry = Rivers.getCourse(this.w, river.cells, river.points ?? null);

    this.riverGeometryCache.set(river.i, geometry);
    return geometry;
  }

  private emitRiverRun(run: RiverRun, cells: number[], result: [number, number, number][]): void {
    const runCells = cells.slice(run.startIdx, run.endIdx + 1);
    const river = this.riversById.get(run.riverId);
    if (!river) return;

    const { points, anchorIndices } = this.getRiverGeometry(river);

    const lo = run.firstCanonicalIndexInRiver;
    const hi = lo + runCells.length - 1;
    const startPoint = anchorIndices[lo];
    const endPoint = anchorIndices[hi];
    let slicePoints: Point[] = points.slice(startPoint, endPoint + 1).map((point) => [point[0], point[1]]);
    let sliceAnchorIndices = anchorIndices.slice(lo, hi + 1).map((idx) => idx - startPoint);

    // Reverse for upstream routes so the output runs in route order.
    if (run.direction === -1) {
      const total = slicePoints.length;
      slicePoints = slicePoints.slice().reverse();
      sliceAnchorIndices = sliceAnchorIndices
        .slice()
        .reverse()
        .map((idx) => total - 1 - idx);
    }

    let nextAnchorPtr = 0;
    let currentCellId = runCells[0];
    const skipFirst = result.length > 0 && result[result.length - 1][2] === runCells[0];
    for (let pk = 0; pk < slicePoints.length; pk++) {
      if (nextAnchorPtr < sliceAnchorIndices.length && sliceAnchorIndices[nextAnchorPtr] === pk) {
        currentCellId = runCells[nextAnchorPtr];
        nextAnchorPtr++;
      }
      if (pk === 0 && skipFirst) continue;
      result.push([slicePoints[pk][0], slicePoints[pk][1], currentCellId]);
    }
  }

  addMeandering(cells: number[], anchors: Point[]): [number, number, number][] {
    const runs = this.findRiverRuns(cells);
    const result: [number, number, number][] = [];
    let runPtr = 0;
    let i = 0;

    while (i < cells.length) {
      if (runPtr < runs.length && runs[runPtr].startIdx === i) {
        const run = runs[runPtr++];
        this.emitRiverRun(run, cells, result);
        i = run.endIdx; // the run's last cell may start the next run (confluence)
      } else {
        const alreadyEmitted = result.length > 0 && result[result.length - 1][2] === cells[i];
        if (!alreadyEmitted) result.push([anchors[i][0], anchors[i][1], cells[i]]);
        i++;
      }
    }

    return result;
  }

  private getPoints(group: string, cells: number[], points: Point[]) {
    if (group === "searoutes") {
      const anchors = cells.map((cellId) => points[cellId]);
      return this.addMeandering(cells, anchors);
    }

    // resolve sharp angles
    const data = cells.map((cellId) => [...points[cellId], cellId]);
    for (let i = 1; i < cells.length - 1; i++) {
      const cellId = cells[i];
      if (this.w.pack.cells.burg[cellId]) continue;

      const [prevX, prevY] = data[i - 1];
      const [currX, currY] = data[i];
      const [nextX, nextY] = data[i + 1];

      const dAx = prevX - currX;
      const dAy = prevY - currY;
      const dBx = nextX - currX;
      const dBy = nextY - currY;
      const angle = Math.abs((Math.atan2(dAx * dBy - dAy * dBx, dAx * dBx + dAy * dBy) * 180) / Math.PI);

      if (angle < ROUTES_SHARP_ANGLE) {
        const middleX = (prevX + nextX) / 2;
        const middleY = (prevY + nextY) / 2;
        let newX: number, newY: number;

        if (angle < ROUTES_VERY_SHARP_ANGLE) {
          newX = rn((currX + middleX * 2) / 3, 2);
          newY = rn((currY + middleY * 2) / 3, 2);
        } else {
          newX = rn((currX + middleX) / 2, 2);
          newY = rn((currY + middleY) / 2, 2);
        }

        if (this.findCellNear(newX, newY, cellId) === cellId) {
          data[i] = [newX, newY, cellId];
          points[cellId] = [data[i][0], data[i][1]]; // change cell coordinate for all routes
        }
      }
    }

    return data; // [[x, y, cell], [x, y, cell]];
  }

  // the cell holding a point near a known cell: the nearest centre among the cell and its neighbours
  private findCellNear(x: number, y: number, cellId: number): number {
    const { p, c } = this.w.pack.cells;
    let best = cellId, bd = (p[cellId][0] - x) ** 2 + (p[cellId][1] - y) ** 2;
    for (const nb of c[cellId]) {
      const d = (p[nb][0] - x) ** 2 + (p[nb][1] - y) ** 2;
      if (d < bd) { bd = d; best = nb; }
    }
    return best;
  }

  // merge routes so that the last cell of one route is the first cell of the next route
  private mergeRoutes(routes: Route[]): Route[] {
    const byStart = new Map<number, number[]>(); // route indices by first cell, ascending
    routes.forEach(({ cells }, index) => {
      const start = cells!.at(0)!;
      byStart.get(start)?.push(index) ?? byStart.set(start, [index]);
    });

    for (let routesMerged = 1; routesMerged; ) {
      routesMerged = 0;
      for (let i = 0; i < routes.length; i++) {
        const thisRoute = routes[i];
        if (thisRoute.merged) continue;

        // the next unmerged route after the last one joined that starts where this one ends
        for (let j = i; ; ) {
          const next = byStart.get(thisRoute.cells!.at(-1)!)?.find((k) => k > j && !routes[k].merged);
          if (next === undefined) break;
          routesMerged++;
          thisRoute.cells = thisRoute.cells!.concat(routes[next].cells!.slice(1));
          routes[next].merged = true;
          j = next;
        }
      }
    }

    return routes;
  }

  private createRoutesData(routes: Route[]) {
    const seaRoutes = this.generateSeaRoutes();
    const mainRoads = this.generateMainRoads();
    const trails = this.generateTrails();
    const pointsArray = this.preparePointsArray();

    for (const { feature, cells, merged } of this.mergeRoutes(mainRoads)) {
      if (merged) continue;
      const points = this.getPoints("roads", cells!, pointsArray);
      routes.push({ i: routes.length, group: "roads", feature, points });
    }

    for (const { feature, cells, merged } of this.mergeRoutes(trails)) {
      if (merged) continue;
      const points = this.getPoints("trails", cells!, pointsArray);
      routes.push({ i: routes.length, group: "trails", feature, points });
    }

    for (const { feature, cells, merged } of this.mergeRoutes(seaRoutes)) {
      if (merged) continue;
      const points = this.getPoints("searoutes", cells!, pointsArray);
      routes.push({ i: routes.length, group: "searoutes", feature, points });
    }

    return routes;
  }

  // direction-aware river graph derived from pack.rivers
  private buildRiverEdges() {
    this.riverEdges = new Map();
    this.riversById = new Map();
    this.riverGeometryCache = new Map();
    for (const river of this.w.pack.rivers) {
      this.riversById.set(river.i, river);
      if (!river.cells || river.cells.length < 2) continue;
      for (let i = 0; i < river.cells.length - 1; i++) {
        const a = river.cells[i];
        const b = river.cells[i + 1];
        if (a < 0 || b < 0) continue;
        if (!this.riverEdges.has(a)) this.riverEdges.set(a, new Map());
        if (!this.riverEdges.has(b)) this.riverEdges.set(b, new Map());
        this.riverEdges.get(a)!.set(b, { riverId: river.i, fromIndex: i });
        this.riverEdges.get(b)!.set(a, { riverId: river.i, fromIndex: i + 1 });
      }
    }
  }

  buildLinks(routes: Route[]): Map<number, Map<number, number>> {
    const links = new Map<number, Map<number, number>>();
    const link = (a: number, b: number, id: number) => {
      let m = links.get(a);
      if (!m) links.set(a, (m = new Map<number, number>()));
      m.set(b, id);
    };

    for (const { points, i: routeId } of routes) {
      const cells = points.map((p) => p[2]);
      for (let i = 0; i < cells.length - 1; i++) {
        const cellId = cells[i];
        const nextCellId = cells[i + 1];
        if (cellId !== nextCellId) {
          link(cellId, nextCellId, routeId);
          link(nextCellId, cellId, routeId);
        }
      }
    }

    return links;
  }

  isConnected(cellId: number): boolean {
    return Boolean(this.links.get(cellId)?.size);
  }

  /** The route between two neighbouring cells, if any */
  getRoute(from: number, to: number): Route | undefined {
    const id = this.links.get(from)?.get(to);
    return id === undefined ? undefined : this.w.pack.routes[id];
  }

  hasRoad(cellId: number): boolean {
    const connections = this.links.get(cellId);
    if (!connections) return false;
    return [...connections.values()].some((routeId) => this.w.pack.routes[routeId]?.group === "roads");
  }

  isCrossroad(cellId: number): boolean {
    const connections = this.links.get(cellId);
    if (!connections) return false;
    if (connections.size > 3) return true;
    return [...connections.values()].filter((routeId) => this.w.pack.routes[routeId]?.group === "roads").length > 2;
  }

  getConnectivityRate(cellId: number): number {
    const connections = this.links.get(cellId);
    if (!connections) return 0;

    const connectivityRateMap: Record<string, number> = { roads: 0.2, trails: 0.1, searoutes: 0.2, default: 0.1 };

    let connectivity = 0.8;
    for (const routeId of connections.values()) {
      const route = this.w.pack.routes[routeId];
      if (!route) continue;
      connectivity += connectivityRateMap[route.group] || connectivityRateMap.default;
    }
    return connectivity;
  }

  generateName({ group, points }: { group: string; points: number[][] }, random: Random): string | undefined {
    if (points.length < 4) return undefined;
    const ra = <T>(array: T[]) => array[Math.floor(random() * array.length)];
    const { cells, burgs } = this.w.pack;

    function getBurgName() {
      const priority = [points.at(-1), points.at(0), ...points.slice(1, -1).reverse()];
      for (const [_x, _y, cellId] of priority as [number, number, number][]) {
        const burgId = cells.burg[cellId];
        if (burgId) return getAdjective(burgs[burgId].name!);
      }
      return null;
    }

    const model = rw(random, models[group] || models.roads);
    const suffix = rw(random, suffixes[group] || suffixes.roads);

    const burgName = getBurgName();
    if (burgName) {
      if (model === "burg_suffix") return `${burgName} ${suffix}`;
      if (model === "the_descriptor_burg_suffix") return `The ${ra(descriptors)} ${burgName} ${suffix}`;
    }
    if (model === "the_descriptor_prefix_suffix") return `The ${ra(descriptors)} ${ra(prefixes)} ${suffix}`;
    return `${ra(prefixes)} ${suffix}`; // no burg on the route, fall back to the burg-free model
  }
}

export const Routes = new RoutesModule();
