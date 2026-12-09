// Adapted from Azgaar's Fantasy Map Generator: src/utils/path-utils.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): connectVertices, meander (with relaxAcuteAngles, alignJoin, cornerCos,
// reflectAcrossLine) and projectToNearestEdge. Changes (ADR 0009): logging is left out (a broken walk
// stops, as in Azgaar's); the other path helpers are not needed yet.
import type { Vertices } from "./voronoi.ts";
import type { Point } from "./utils.ts";

/** The chain of vertices around a group of cells, from a starting vertex on its edge. */
export const connectVertices = ({
  vertices,
  startingVertex,
  ofSameType,
  addToChecked,
  closeRing
}: {
  vertices: Vertices;
  startingVertex: number;
  ofSameType: (cellId: number) => boolean;
  addToChecked?: (cellId: number) => void;
  closeRing?: boolean;
}): number[] => {
  const MAX_ITERATIONS = vertices.c.length;
  const chain: number[] = []; // vertices chain to form a path

  let next = startingVertex;
  for (let i = 0; i === 0 || next !== startingVertex; i++) {
    const previous = chain.at(-1);
    const current = next;
    chain.push(current);

    const neibCells = vertices.c[current];
    if (addToChecked) neibCells.filter(ofSameType).forEach(addToChecked);

    const [c1, c2, c3] = neibCells.map(ofSameType);
    const [v1, v2, v3] = vertices.v[current];

    if (v1 !== previous && c1 !== c2) next = v1;
    else if (v2 !== previous && c2 !== c3) next = v2;
    else if (v3 !== previous && c1 !== c3) next = v3;

    // a hull half-edge has no opposite triangle, so `vertices.v` holds -1 for it
    if (next < 0 || next >= vertices.c.length) break;
    if (next === current) break;
    if (i === MAX_ITERATIONS) break;
  }

  if (closeRing) chain.push(startingVertex);
  return chain;
};

type MeanderOptions = {
  anchors?: Point[];
  meandering?: number;
  startStep?: number;
  cellCount?: number;
  isWaterCell?: boolean[];
  bounds?: { width: number; height: number };
  endDirection?: Point; // flow of the course the path joins at its last anchor
};

const WATER_MEANDER_SCALE = 0.25;
const RELAX_ITERATIONS = 4;
const MAX_JOIN_ANGLE = Math.PI / 5;
const MAX_JOIN_TURN = Math.PI / 5;

/** A course through cell centres with meander points between them. */
export const meander = (cells: number[], cellPositions: Point[], options: MeanderOptions = {}) => {
  const meandering = options.meandering ?? 0.5;
  const customAnchors = options.anchors;
  const bounds = options.bounds;
  const startStep = options.startStep ?? 10;
  const cellCount = options.cellCount ?? cells.length;
  const isWaterCell = options.isWaterCell;

  const anchorPoints: Point[] = cells.map((cell, i) => {
    if (customAnchors?.[i]) return customAnchors[i];
    if (cell === -1) {
      const prevCell = cells[i - 1];
      const prev: Point = prevCell !== undefined && prevCell >= 0 ? cellPositions[prevCell] : [0, 0];
      if (!bounds) return prev;
      return projectToNearestEdge(prev, bounds.width, bounds.height);
    }
    return cellPositions[cell];
  });

  const points: Point[] = [];
  const anchorIndices: number[] = [];
  const lastStep = cells.length - 1;
  let step = startStep;

  for (let i = 0; i <= lastStep; i++, step++) {
    if (!anchorPoints[i]) continue;
    const [x1, y1] = anchorPoints[i];
    anchorIndices.push(points.length);
    points.push([x1, y1]);

    if (i === lastStep) break;

    const nextCell = cells[i + 1];
    if (nextCell === -1) continue; // boundary anchor will be emitted on next iter without interpolation

    if (!anchorPoints[i + 1]) continue;
    const [x2, y2] = anchorPoints[i + 1];
    const dist2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (dist2 <= 25 && cellCount >= 6) continue;

    let meanderVal = meandering + 1 / step + Math.max(meandering - step / 100, 0);
    if (isWaterCell && (isWaterCell[i] || isWaterCell[i + 1])) meanderVal *= WATER_MEANDER_SCALE;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const sinMeander = Math.sin(angle) * meanderVal;
    const cosMeander = Math.cos(angle) * meanderVal;

    if (step < 20 && (dist2 > 64 || (dist2 > 36 && cellCount < 5))) {
      const p1x = (x1 * 2 + x2) / 3 + -sinMeander;
      const p1y = (y1 * 2 + y2) / 3 + cosMeander;
      const p2x = (x1 + x2 * 2) / 3 + sinMeander / 2;
      const p2y = (y1 + y2 * 2) / 3 - cosMeander / 2;
      points.push([p1x, p1y], [p2x, p2y]);
    } else if (dist2 > 25 || cellCount < 6) {
      const p1x = (x1 + x2) / 2 + -sinMeander;
      const p1y = (y1 + y2) / 2 + cosMeander;
      points.push([p1x, p1y]);
    }
  }

  relaxAcuteAngles(points, anchorIndices);
  if (options.endDirection) alignJoin(points, anchorIndices, options.endDirection);
  return { points, anchorIndices };
};

// Gently bend the end toward the flow it joins, leaving the course before the last meander point
function alignJoin(points: Point[], anchorIndices: number[], [dx, dy]: Point): void {
  const last = points.length - 1;
  if (anchorIndices.at(-1) !== last) return;

  const [x, y] = points[last];
  const [px, py] = points[last - 1];
  const approach = Math.atan2(y - py, x - px);
  const offFlow = approach - Math.atan2(dy, dx);
  const deviation = Math.atan2(Math.sin(offFlow), Math.cos(offFlow));
  if (Math.abs(deviation) <= MAX_JOIN_ANGLE) return;

  const turn = Math.sign(deviation) * Math.min(Math.abs(deviation) - MAX_JOIN_ANGLE, MAX_JOIN_TURN);
  const length = Math.hypot(x - px, y - py);
  const back = (angle: number, distance: number): Point => [
    x - Math.cos(angle) * distance,
    y - Math.sin(angle) * distance
  ];
  if (anchorIndices.at(-2) !== last - 1) points[last - 1] = back(approach - turn / 2, length); // spread the turn
  points.splice(last, 0, back(approach - turn, length / 2));
  anchorIndices[anchorIndices.length - 1]++;
}

function cornerCos(a: Point, b: Point, c: Point): number {
  const ax = a[0] - b[0];
  const ay = a[1] - b[1];
  const cx = c[0] - b[0];
  const cy = c[1] - b[1];
  const la = Math.hypot(ax, ay);
  const lc = Math.hypot(cx, cy);
  if (la === 0 || lc === 0) return -1;
  return (ax * cx + ay * cy) / (la * lc);
}

function reflectAcrossLine(m: Point, P: Point, Q: Point): Point {
  const dx = Q[0] - P[0];
  const dy = Q[1] - P[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return [m[0], m[1]];
  const t = ((m[0] - P[0]) * dx + (m[1] - P[1]) * dy) / len2;
  const footX = P[0] + t * dx;
  const footY = P[1] + t * dy;
  return [2 * footX - m[0], 2 * footY - m[1]];
}

function relaxAcuteAngles(points: Point[], anchorIndices: number[]): void {
  const n = points.length;
  if (n < 3) return;

  const isAnchor = new Uint8Array(n);
  for (const idx of anchorIndices) isAnchor[idx] = 1;

  // The two anchors bounding each meander point define its segment baseline (the axis to flip about).
  const prevAnchor = new Int32Array(n).fill(-1);
  const nextAnchor = new Int32Array(n).fill(-1);
  for (let i = 0, last = -1; i < n; i++) {
    prevAnchor[i] = last;
    if (isAnchor[i]) last = i;
  }
  for (let i = n - 1, last = -1; i >= 0; i--) {
    nextAnchor[i] = last;
    if (isAnchor[i]) last = i;
  }

  // Penalty for an acute corner at vertex i
  const acuteCost = (pos: (k: number) => Point, i: number): number => {
    if (i <= 0 || i >= n - 1) return 0; // endpoints have no corner
    const cos = cornerCos(pos(i - 1), pos(i), pos(i + 1));
    return Math.max(cos, 0);
  };

  for (let iter = 0; iter < RELAX_ITERATIONS; iter++) {
    const snapshot = points.map(p => [p[0], p[1]] as Point);
    const at = (k: number) => snapshot[k];
    let flippedAny = false;

    for (let i = 1; i < n - 1; i++) {
      if (isAnchor[i]) continue; // never move a real control point
      const p = prevAnchor[i];
      const q = nextAnchor[i];
      if (p < 0 || q < 0) continue;

      const flipped = reflectAcrossLine(snapshot[i], snapshot[p], snapshot[q]);
      const withFlip = (k: number) => (k === i ? flipped : snapshot[k]);

      // Score the three corners this point participates in (at i-1, i, i+1) before and after the flip.
      const before = acuteCost(at, i - 1) + acuteCost(at, i) + acuteCost(at, i + 1);
      const after = acuteCost(withFlip, i - 1) + acuteCost(withFlip, i) + acuteCost(withFlip, i + 1);

      if (after < before - 1e-6) {
        points[i][0] = flipped[0];
        points[i][1] = flipped[1];
        flippedAny = true;
      }
    }

    if (!flippedAny) break; // converged — no beneficial flip left
  }
}

// Snap a point to the closest edge of the [0,width]×[0,height] rectangle
export function projectToNearestEdge(point: Point, width: number, height: number): Point {
  const [x, y] = point;
  const minDist = Math.min(y, height - y, x, width - x);
  if (minDist === y) return [x, 0];
  if (minDist === height - y) return [x, height];
  if (minDist === x) return [0, y];
  return [width, y];
}
