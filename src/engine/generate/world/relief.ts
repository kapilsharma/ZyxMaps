// Adapted from Azgaar's Fantasy Map Generator: src/model/physical/relief-generator.ts (MIT; notice in
// THIRD-PARTY-NOTICES.md): `generate`, `claim`, `placeCell`, `placeRule`, `spacedPoints`, `samplePoints`,
// `ruleSize`, `spacing`, the default rules and `poissonDiscSampler` (Mike Bostock's, as Azgaar notes). Changes
// (ADR 0009, issue #9): `pack`, `grid` and Math.random come from the World and random function passed in; d3's
// quadtree is burgs.ts's PointIndex and d3's polygonContains a ray test of ours; spacing and sizes are scaled from
// Azgaar's usual cell size to this map's (as river widths are), at a density of 0.25 (his default is 0.4). Only the
// height rules are placed (snowy mountains, mountains, hills): the biomes' pools of trees, grass and dunes would be
// up to about 190,000 icons on a world map, and our forests and biome colours show what they would.
import type { Random } from "../random.ts";
import type { World } from "./context.ts";
import { PointIndex } from "./burgs.ts";
import type { Point } from "./utils.ts";

export type ReliefType = "mountSnow" | "mount" | "hill";
/** An icon: its type, the top-left corner of its box and its size, in map units */
export interface ReliefIcon { type: ReliefType; x: number; y: number; s: number }

interface Rule { type: ReliefType; height: { min: number; max: number }; density: number; size: { min: number; max: number }; temperature: { max: number | null } }

/** Azgaar's default rules, the first that matches a cell wins */
const RULES: Rule[] = [
  { type: "mountSnow", height: { min: 71, max: 100 }, density: 100, size: { min: 20.8, max: 44 }, temperature: { max: -1 } },
  { type: "mount", height: { min: 71, max: 100 }, density: 100, size: { min: 20.8, max: 44 }, temperature: { max: null } },
  { type: "hill", height: { min: 50, max: 70 }, density: 100, size: { min: 8, max: 12 }, temperature: { max: null } }
];
const SIZE_GROWTH = 0.8; // what a rule's icon size gains per height unit above the rule's lowest height
const DENSITY = 0.25; // Azgaar's default is 0.4 (styles.relief.options.density); our bolder symbols crowd at that, so a little sparser
const AZGAAR_SPACING = 14.4; // his usual cell size: a 1920 x 1080 map of 10,000 cells

class ReliefModel {
  generate(w: World, random: Random): ReliefIcon[] {
    const { cells } = w.pack;
    const k = w.grid.spacing / AZGAAR_SPACING;
    const order = Array.from(cells.i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } // d3.shuffle
    const relief: ReliefIcon[] = [];
    const placed = new Map<Rule, PointIndex>();
    for (const i of order) this.placeCell(w, i, k, relief, placed, random);
    relief.sort((a, b) => a.y + a.s - (b.y + b.s)); // an icon whose box ends lower draws on top
    return relief;
  }

  // the first rule a land cell matches
  private claim(w: World, cell: number): Rule | undefined {
    const height = w.pack.cells.h[cell];
    if (height < 20) return undefined;
    const temp = w.grid.cells.temp[w.pack.cells.g[cell]];
    return RULES.find((rule) => height >= rule.height.min && height <= rule.height.max && (rule.temperature.max === null || temp <= rule.temperature.max));
  }

  private placeCell(w: World, i: number, k: number, relief: ReliefIcon[], placed: Map<Rule, PointIndex>, random: Random): void {
    const cells = w.pack.cells;
    if (cells.h[i] < 20) return; // no icons on water
    if (cells.r[i]) return; // no icons on rivers
    const rule = this.claim(w, i);
    if (!rule) return;
    const radius = (2 / (rule.density / 100) / DENSITY) * k;
    let tree = placed.get(rule);
    if (!tree) placed.set(rule, (tree = new PointIndex(radius * 4)));
    const points = [...this.samplePoints(w, i, radius, random)].filter(([x, y]) => !tree!.has(x, y, radius));
    for (const p of points) tree.add(p);
    if (!points.length) return;
    const s = Math.min(Math.max(rule.size.min + SIZE_GROWTH * (cells.h[i] - rule.height.min), rule.size.min), rule.size.max) * k;
    for (const [cx, cy] of points) relief.push({ type: rule.type, x: cx - s / 2, y: cy - s / 2, s });
  }

  // Poisson-disc points inside the cell polygon
  private *samplePoints(w: World, i: number, radius: number, random: Random): Generator<Point> {
    const polygon = w.pack.cells.v[i].map((v) => w.pack.vertices.p[v]);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of polygon) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (const point of poissonDiscSampler(minX, minY, maxX, maxY, radius, 3, random)) if (contains(polygon, point)) yield point;
  }
}

// whether a point is inside a polygon: an even-odd ray test
function contains(polygon: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Mike Bostock's Poisson-disc sampler, as in Azgaar's code: points at least r apart within a rectangle */
function* poissonDiscSampler(x0: number, y0: number, x1: number, y1: number, r: number, k: number, random: Random): Generator<Point> {
  if (!(x1 >= x0) || !(y1 >= y0) || !(r > 0)) return;

  const width = x1 - x0;
  const height = y1 - y0;
  const r2 = r * r;
  const r2_3 = 3 * r2;
  const cellSize = r * Math.SQRT1_2;
  const gridWidth = Math.ceil(width / cellSize);
  const gridHeight = Math.ceil(height / cellSize);
  const grid: (Point | undefined)[] = new Array(gridWidth * gridHeight);
  const queue: Point[] = [];

  function far(x: number, y: number) {
    const i = (x / cellSize) | 0;
    const j = (y / cellSize) | 0;
    const i0 = Math.max(i - 2, 0);
    const j0 = Math.max(j - 2, 0);
    const i1 = Math.min(i + 3, gridWidth);
    const j1 = Math.min(j + 3, gridHeight);
    for (let j = j0; j < j1; ++j) {
      const o = j * gridWidth;
      for (let i = i0; i < i1; ++i) {
        const s = grid[o + i];
        if (s) {
          const dx = s[0] - x;
          const dy = s[1] - y;
          if (dx * dx + dy * dy < r2) return false;
        }
      }
    }
    return true;
  }

  function sample(x: number, y: number): Point {
    const point: Point = [x, y];
    grid[gridWidth * ((y / cellSize) | 0) + ((x / cellSize) | 0)] = point;
    queue.push(point);
    return [x + x0, y + y0];
  }

  yield sample(width / 2, height / 2);

  pick: while (queue.length) {
    const i = (random() * queue.length) | 0;
    const parent = queue[i];

    for (let j = 0; j < k; ++j) {
      const a = 2 * Math.PI * random();
      const rr = Math.sqrt(random() * r2_3 + r2);
      const x = parent[0] + rr * Math.cos(a);
      const y = parent[1] + rr * Math.sin(a);
      if (0 <= x && x < width && 0 <= y && y < height && far(x, y)) {
        yield sample(x, y);
        continue pick;
      }
    }

    const last = queue.pop();
    if (last !== undefined && i < queue.length) queue[i] = last;
  }
}

export const Relief = new ReliefModel();
