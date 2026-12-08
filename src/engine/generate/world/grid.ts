// Adapted from Azgaar's Fantasy Map Generator: src/model/graph/grid-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009):
// - the seeded random function is passed in, instead of `Math.random = Alea(seed)`;
// - the Voronoi diagram is built by our `graphFromPoints` (Delaunator, as in Azgaar's voronoi.ts), which
//   closes the edge cells with its own ring of outside points instead of Azgaar's boundary points. It
//   keeps Azgaar's cell order (row by row), so `Lattice.findSlot` finds cells the same way, and it gives
//   the cell polygons the rest of the engine draws with;
// - the lake steps of this file (deep depressions, lakes near the sea) come with the physical steps (#4);
//   the raster helpers for images are left out.
import { graphFromPoints, neighbours, type CellGraph } from "../graph.ts";
import type { Random } from "../random.ts";
import { Lattice, DEFAULT_JITTER, type LatticeGraph, type Sampling } from "./lattice.ts";
import { rn, type Point } from "./utils.ts";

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

  /** the lattice step that makes each cell cover the same area */
  private getSpacing(cellsDesired: number, width: number, height: number): number {
    return rn(Math.sqrt((width * height) / cellsDesired), 2);
  }
}

export const Grid = new GridModule();
