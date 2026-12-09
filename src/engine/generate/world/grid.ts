// Adapted from Azgaar's Fantasy Map Generator: src/model/graph/grid-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009):
// - the seeded random function is passed in, instead of `Math.random = Alea(seed)`;
// - the Voronoi diagram is built by our `graphFromPoints` (Delaunator, as in Azgaar's voronoi.ts), which
//   closes the edge cells with its own ring of outside points instead of Azgaar's boundary points. It
//   keeps Azgaar's cell order (row by row), so `Lattice.findSlot` finds cells the same way, and it gives
//   the cell polygons the rest of the engine draws with;
// - the lake steps (deep depressions, lakes near the sea) take the World (#4); the raster helpers for
//   images are left out.
import { graphFromPoints, neighbours, type CellGraph } from "../graph.ts";
import type { Random } from "../random.ts";
import { Lattice, DEFAULT_JITTER, type LatticeGraph, type Sampling } from "./lattice.ts";
import { rn, type Point } from "./utils.ts";
import type { World } from "./context.ts";

const SEA_LEVEL = 20;

export interface GridCells {
  /** neighbouring cells */
  c: number[][];
  /** 1 for a cell on the map edge */
  b: number[];
  /** cell indexes */
  i: Uint32Array;
  /** heights, 0–100; 20 is sea level */
  h: Uint8Array;
}

export interface GridGraph extends LatticeGraph {
  width: number;
  height: number;
  points: Point[];
  boundary: Point[];
  cells: GridCells;
  /** the same cells as the engine's cell graph (polygons, flat arrays) */
  graph: CellGraph;
}

export interface GridSettings {
  width: number;
  height: number;
  /** the number of cells asked for; the grid has about as many */
  points: number;
  sampling?: Sampling;
  jitter?: number;
}

const EDGE_RINGS = 3;

class GridModule {
  private visited = new Uint32Array(0); // getRings stamps per cell
  private visit = 0;

  generate(random: Random, settings: GridSettings): GridGraph {
    const { width, height, points: cellsDesired } = settings;
    const sampling = settings.sampling ?? "square";
    const jitter = settings.jitter ?? DEFAULT_JITTER;
    const spacing = this.getSpacing(cellsDesired, width, height);
    const { cellsX, cellsY, points, boundary } = Lattice.placePoints({ sampling, width, height, spacing, jitter }, random);

    const graph = graphFromPoints(width, height, points.flat(), spacing);
    const c: number[][] = [];
    const b: number[] = [];
    for (let i = 0; i < graph.n; i++) {
      c.push(Array.from(neighbours(graph, i)));
      b.push(graph.border[i]);
    }
    const cells: GridCells = { c, b, i: Uint32Array.from({ length: graph.n }, (_, i) => i), h: new Uint8Array(graph.n) };
    return { width, height, sampling, spacing, cellsX, cellsY, boundary, points, cells, graph };
  }

  /** cell at the given coordinates: the lattice slot, then the closest neighbour until none is closer */
  findCell(x: number, y: number, graph: GridGraph): number {
    const { points, cells } = graph;
    let cellId = Lattice.findSlot(x, y, graph);
    let distance = (points[cellId][0] - x) ** 2 + (points[cellId][1] - y) ** 2;

    for (let checked = -1; checked !== cellId; ) {
      checked = cellId;
      // the boundary pseudo-points cut the walk along the map edge, there it looks a few rings around
      const candidates = cells.b[checked] ? this.getRings(checked, EDGE_RINGS, cells.c) : cells.c[checked];
      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        const candidateDistance = (points[candidate][0] - x) ** 2 + (points[candidate][1] - y) ** 2;
        if (candidateDistance >= distance) continue;
        cellId = candidate;
        distance = candidateDistance;
      }
    }

    return cellId;
  }

  /** the cell and every cell up to the given number of neighbour steps away */
  private getRings(cellId: number, rings: number, neighbors: number[][]): number[] {
    // a visit stamps the cells it reaches, so no visited list is searched or allocated
    if (this.visited.length < neighbors.length || this.visit === 0xffffffff) {
      this.visited = new Uint32Array(neighbors.length);
      this.visit = 0;
    }
    const visit = ++this.visit;
    const { visited } = this;

    const found = [cellId];
    visited[cellId] = visit;
    for (let ring = 0, start = 0; ring < rings; ring++) {
      const end = found.length; // the previous ring is found[start..end)
      for (let i = start; i < end; i++) {
        const cellNeighbors = neighbors[found[i]];
        for (let j = 0; j < cellNeighbors.length; j++) {
          const neighborId = cellNeighbors[j];
          if (visited[neighborId] === visit) continue;
          visited[neighborId] = visit;
          found.push(neighborId);
        }
      }
      start = end;
    }
    return found;
  }


  /** turn depressions that cannot pour to water into lakes */
  addDeepDepressionLakes(w: World): void {
    const { cells, features } = w.grid;

    for (const lakeCells of this.findDeepDepressionLakes(cells, w.options.lakeElevationLimit)) {
      const featureId = features.length;

      for (const i of lakeCells) {
        cells.h[i] = 19;
        cells.t[i] = -1;
        cells.f[i] = featureId;

        for (const n of cells.c[i]) {
          if (!lakeCells.includes(n)) cells.t[n] = 1; // the lake shore is a coastline now
        }
      }

      features.push({ i: featureId, land: false, border: false, type: "lake" });
    }
  }

  /** cell groups of the land depressions that cannot pour to water within the elevation limit: the lakes to be */
  findDeepDepressionLakes(cells: Pick<GridCells, "i" | "c" | "b" | "h">, elevationLimit: number): number[][] {
    if (elevationLimit === 80) return [];

    const { c, b } = cells;
    const h = Uint8Array.from(cells.h); // lakes form in turn: an earlier one is the water a later check can reach
    const lakes: number[][] = [];
    const checked = new Uint32Array(h.length); // id of the search that checked the cell
    const drainsAt = new Uint16Array(h.length).fill(0xffff); // lowest threshold a search from the cell reached water at

    for (const i of cells.i) {
      if (b[i] || h[i] < SEA_LEVEL) continue;
      if (c[i].some(n => h[n] < h[i])) continue;

      let deep = true;
      const threshold = h[i] + elevationLimit;
      const queue = [i];
      const visited = [i];
      checked[i] = i + 1;

      // check if elevated cell can potentially pour to water
      while (deep && queue.length) {
        const q = queue.pop() as number;

        for (const n of c[q]) {
          if (checked[n] === i + 1) continue;
          if (h[n] >= threshold) continue;
          if (h[n] < SEA_LEVEL || drainsAt[n] <= threshold) {
            deep = false;
            break;
          }

          checked[n] = i + 1;
          queue.push(n);
          visited.push(n);
        }
      }

      if (!deep) {
        // lakes only add water, so cells that reached it still do in later checks
        for (const n of visited) if (drainsAt[n] > threshold) drainsAt[n] = threshold;
        continue;
      }
      const lakeCells = [i, ...c[i].filter(n => h[n] === h[i])];
      for (const cell of lakeCells) h[cell] = 19;
      lakes.push(lakeCells);
    }

    return lakes;
  }

  /** near sea lakes get a lot of water inflow, most of them should break the threshold and flow out to sea (see Ancylus Lake) */
  openNearSeaLakes(w: World): void {
    if (w.options.template === "atoll") return; // no need for Atolls

    const { cells, features } = w.grid;
    if (!features.find(f => f && f.type === "lake")) return; // no lakes
    const LIMIT = 22; // max height that can be breached by water

    const removeLake = (lakeCellId: number, thresholdCellId: number, lakeFeatureId: number, oceanFeatureId: number) => {
      cells.h[thresholdCellId] = 19;
      cells.t[thresholdCellId] = -1;
      cells.f[thresholdCellId] = oceanFeatureId;
      for (const c of cells.c[thresholdCellId]) {
        if (cells.h[c] >= SEA_LEVEL) cells.t[c] = 1; // mark as coastline
      }

      const queue = [lakeCellId];
      cells.f[lakeCellId] = oceanFeatureId;
      while (queue.length) {
        for (const n of cells.c[queue.pop()!]) {
          if (cells.f[n] !== lakeFeatureId) continue;
          cells.f[n] = oceanFeatureId;
          queue.push(n);
        }
      }
      features[lakeFeatureId].type = "ocean"; // mark former lake as ocean
    };

    for (const i of cells.i) {
      const lakeFeatureId = cells.f[i];
      if (features[lakeFeatureId].type !== "lake") continue; // not a lake

      check_neighbours: for (const c of cells.c[i]) {
        if (cells.t[c] !== 1 || cells.h[c] > LIMIT) continue; // water cannot break this

        for (const n of cells.c[c]) {
          const ocean = cells.f[n];
          if (features[ocean].type !== "ocean") continue; // not an ocean
          removeLake(i, c, lakeFeatureId, ocean);
          break check_neighbours;
        }
      }
    }
  }

  /** the lattice step that makes each cell cover the same area */
  private getSpacing(cellsDesired: number, width: number, height: number): number {
    return rn(Math.sqrt((width * height) / cellsDesired), 2);
  }
}

export const Grid = new GridModule();
