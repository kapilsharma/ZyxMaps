// Voronoi cell graph (ADR 0005): jittered points, Delaunay triangulation (Delaunator, ISC), and each
// point's Voronoi cell. Points outside the map close the border cells; they are not cells themselves.
import Delaunator from "delaunator";
import type { Random } from "./random.ts";

export interface CellGraph {
  width: number; height: number;
  /** Number of real cells (inside the map). */
  n: number;
  spacing: number;
  x: Float64Array; y: Float64Array;
  /** Neighbours of cell i: nbr.slice(nbrStart[i], nbrStart[i + 1]); only real cells. */
  nbrStart: Int32Array; nbr: Int32Array;
  /** Cell i touches the map edge (has an outside point as neighbour). */
  border: Uint8Array;
  /** Voronoi vertices (triangle circumcentres). */
  vx: Float64Array; vy: Float64Array;
  /** Cell i's polygon: vertex ids cellVerts.slice(cellStart[i], cellStart[i + 1]), counter-clockwise on screen. */
  cellStart: Int32Array; cellVerts: Int32Array;
  /** Neighbour across each polygon edge (edge k goes from vertex k to k+1); -1 when outside the map. Same indexing as cellVerts. */
  cellEdgeNbr: Int32Array;
}

export function buildGraph(width: number, height: number, cells: number, rnd: Random): CellGraph {
  const spacing = Math.sqrt((width * height) / cells);
  const cols = Math.round(width / spacing), rows = Math.round(height / spacing);
  const sx = width / cols, sy = height / rows;
  const pts: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    pts.push((i + 0.5 + (rnd() - 0.5) * 0.9) * sx, (j + 0.5 + (rnd() - 0.5) * 0.9) * sy);
  }
  return graphFromPoints(width, height, pts, spacing);
}

/**
 * The cell graph of any points inside the map (flat x,y), for cells of varying size (a city: small in the
 * middle, large outside). `spacing` sets the ring of outside points that closes the border cells.
 */
export function graphFromPoints(width: number, height: number, inside: number[], spacing: number): CellGraph {
  const pts = inside.slice(); const n = pts.length / 2;
  // a ring of outside points, so border cells are closed and inside the map is fully covered
  const cols = Math.max(1, Math.round(width / spacing)), rows = Math.max(1, Math.round(height / spacing));
  const sx = width / cols, sy = height / rows, ox = sx, oy = sy;
  for (let i = -1; i <= cols; i++) { pts.push((i + 0.5) * sx, -oy * 0.5, (i + 0.5) * sx, height + oy * 0.5); }
  for (let j = 0; j < rows; j++) { pts.push(-ox * 0.5, (j + 0.5) * sy, width + ox * 0.5, (j + 0.5) * sy); }
  const d = new Delaunator(Float64Array.from(pts));
  const { triangles, halfedges } = d;
  const nt = triangles.length / 3;
  const vx = new Float64Array(nt), vy = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = triangles[3 * t] * 2, b = triangles[3 * t + 1] * 2, c = triangles[3 * t + 2] * 2;
    const ax = pts[a], ay = pts[a + 1], bx = pts[b], by = pts[b + 1], cx = pts[c], cy = pts[c + 1];
    const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    vx[t] = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / dd;
    vy[t] = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / dd;
  }
  // one incoming halfedge per point; for hull points, the leftmost so the walk covers all triangles
  const inedge = new Int32Array(pts.length / 2).fill(-1);
  for (let e = 0; e < triangles.length; e++) {
    const p = triangles[e % 3 === 2 ? e - 2 : e + 1];
    if (halfedges[e] === -1 || inedge[p] === -1) inedge[p] = e;
  }
  const nbrStart = new Int32Array(n + 1), cellStart = new Int32Array(n + 1);
  const nbrList: number[] = [], verts: number[] = [], edgeNbr: number[] = [];
  const border = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    nbrStart[p] = nbrList.length; cellStart[p] = verts.length;
    const e0 = inedge[p]; let e = e0;
    do {
      const t = Math.floor(e / 3);
      const q = triangles[e]; // the point across edge e (edge e goes q -> p)
      verts.push(t);
      if (q < n) { nbrList.push(q); } else border[p] = 1;
      const nx = e % 3 === 2 ? e - 2 : e + 1; // next halfedge in the triangle, starts at p
      e = halfedges[nx];
      // polygon edge from circumcentre t to the next one is shared with the point at the far end of halfedge nx
      const across = triangles[nx % 3 === 2 ? nx - 2 : nx + 1];
      edgeNbr.push(across < n ? across : -1);
    } while (e !== -1 && e !== e0);
  }
  nbrStart[n] = nbrList.length; cellStart[n] = verts.length;
  return {
    width, height, n, spacing, x: Float64Array.from(pts.slice(0, 2 * n).filter((_, i) => i % 2 === 0)), y: Float64Array.from(pts.slice(0, 2 * n).filter((_, i) => i % 2 === 1)),
    nbrStart, nbr: Int32Array.from(nbrList), border, vx, vy, cellStart, cellVerts: Int32Array.from(verts), cellEdgeNbr: Int32Array.from(edgeNbr),
  };
}

export function neighbours(g: CellGraph, i: number): Int32Array { return g.nbr.subarray(g.nbrStart[i], g.nbrStart[i + 1]); }

/** Flat x,y polygon of cell i. */
export function cellPolygon(g: CellGraph, i: number): number[] {
  const out: number[] = [];
  for (let k = g.cellStart[i]; k < g.cellStart[i + 1]; k++) out.push(g.vx[g.cellVerts[k]], g.vy[g.cellVerts[k]]);
  return out;
}

/** The cell nearest to (x, y): a walk over neighbours from a starting cell. */
export function findCell(g: CellGraph, x: number, y: number, start = 0): number {
  let c = start, best = (g.x[c] - x) ** 2 + (g.y[c] - y) ** 2;
  for (;;) {
    let next = -1;
    for (const q of neighbours(g, c)) { const d = (g.x[q] - x) ** 2 + (g.y[q] - y) ** 2; if (d < best) { best = d; next = q; } }
    if (next < 0) return c;
    c = next;
  }
}
