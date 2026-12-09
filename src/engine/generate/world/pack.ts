// Adapted from Azgaar's Fantasy Map Generator: src/model/graph/pack-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md). Changes (ADR 0009): `grid`, `pack` and `options` come from the World passed
// in; d3's polygonArea comes from ./utils.ts. Left out: the quadtree lookups and the revision counter,
// which serve Azgaar's editors.
import type { PackCells, World } from "./context.ts";
import { DEFAULT_JITTER, Lattice } from "./lattice.ts";
import { calculateVoronoi } from "./voronoi.ts";
import { polygonArea, rn, TYPED_ARRAY_MAX, type Point } from "./utils.ts";

const SEA_LEVEL = 20;

class PackModule {
  /** deep ocean points dropped and coastal cells split so packed graph has a higher resolution where needed */
  generate(w: World): void {
    const { grid } = w;
    const { cells: gridCells, points, features, spacing, sampling, boundary } = grid;
    const newCells: { p: Point[]; g: number[]; h: number[] } = { p: [], g: [], h: [] };
    // coastal pairs further apart get a point between; the more regular the lattice, the fewer pairs qualify
    const jitter = DEFAULT_JITTER; // the grid's jitter (Zyx Maps always uses the classic grid)
    const splitDistance = Lattice.getSteps(sampling, spacing).neighborDistance * (1 + (DEFAULT_JITTER - jitter));
    const splitDistance2 = splitDistance ** 2;

    const addNewPoint = (gridCellId: number, x: number, y: number, height: number) => {
      newCells.p.push([x, y]);
      newCells.g.push(gridCellId);
      newCells.h.push(height);
    };

    for (const i of gridCells.i) {
      const height = gridCells.h[i];
      const type = gridCells.t[i];

      if (height < SEA_LEVEL && type !== -1 && type !== -2) continue; // exclude all deep ocean points
      if (type === -2 && (i % 4 === 0 || features[gridCells.f[i]].type === "lake")) continue; // exclude non-coastal lake points

      const [x, y] = points[i];
      addNewPoint(i, x, y, height);

      // add additional points for cells along coast
      if (type === 1 || type === -1) {
        if (gridCells.b[i]) continue; // not for near-border cells

        for (const e of gridCells.c[i]) {
          if (i > e) continue;
          if (gridCells.t[e] !== type) continue;

          const dist2 = (y - points[e][1]) ** 2 + (x - points[e][0]) ** 2;
          if (dist2 < splitDistance2) continue; // too close to each other
          addNewPoint(i, rn((x + points[e][0]) / 2, 1), rn((y + points[e][1]) / 2, 1), height);
        }
      }
    }

    const { cells, vertices } = calculateVoronoi(newCells.p, boundary);
    const packCells = cells as PackCells;
    packCells.p = newCells.p;
    packCells.g = Uint32Array.from(newCells.g); // parent grid cell of every packed cell
    packCells.h = Uint8Array.from(newCells.h);
    packCells.area = new Uint16Array(cells.i.length).map((_, cellId) =>
      Math.min(Math.abs(polygonArea(this.getPolygon(packCells, vertices.p, cellId))), TYPED_ARRAY_MAX.UINT16)
    );
    w.pack = { cells: packCells, vertices, features: [], rivers: [], cultures: [], burgs: [], states: [], provinces: [], routes: [], religions: [], markers: [] };
  }

  /** cell polygon points */
  getPolygon(cells: { v: number[][] }, vertexPoints: Point[], cellId: number): Point[] {
    return cells.v[cellId].map(vertexId => vertexPoints[vertexId]);
  }
}

export const Pack = new PackModule();
