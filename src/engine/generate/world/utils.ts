/*! Zyx Maps world generation (src/engine/generate/world/) is adapted from Azgaar's Fantasy Map Generator,
 * https://github.com/Azgaar/Fantasy-Map-Generator, under this license (also in THIRD-PARTY-NOTICES.md):
 *
 * MIT License
 *
 * Copyright 2017-2024 Max Haniyeu (Azgaar), azgaar.fmg@yandex.com
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * You can produce, without restrictions, any derivative works from the original
 * software and even reap commercial benefits from the sale of the secondary product.
 * The derivates include created maps, map images, screenshots, videos, and other materials.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
// Adapted from Azgaar's Fantasy Map Generator: src/utils/number-utils.ts and src/utils/probability-utils.ts (MIT).
// Changes (ADR 0009): every function that rolled `Math.random` takes the seeded random function instead;
// d3's `mean` and `leastIndex` are replaced by the two small helpers at the end.
import type { Random } from "../random.ts";

export type Point = [number, number];

/** Round to `d` decimals. */
export const rn = (v: number, d = 0) => {
  const m = 10 ** d;
  return Math.round(v * m) / m;
};

/** Clamp a number between a minimum and a maximum. */
export const minmax = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Clamp a number between 0 and 100. */
export const lim = (v: number) => minmax(v, 0, 100);

/** A random integer from min to max inclusive (or a float in [0, 1) without arguments). */
export const rand = (random: Random, min?: number, max?: number): number => {
  if (min === undefined && max === undefined) return random();
  if (max === undefined) {
    max = min;
    min = 0;
  }
  return Math.floor(random() * (max! - min! + 1)) + min!;
};

/** True with the given probability (0 to 1). */
export const P = (random: Random, probability: number): boolean => {
  if (probability >= 1) return true;
  if (probability <= 0) return false;
  return random() < probability;
};

/** A key of the object, picked at random, weighted by its value. */
export const rw = (random: Random, object: { [key: string]: number }): string => {
  const array: string[] = [];
  for (const key in object) {
    for (let i = 0; i < object[key]; i++) {
      array.push(key);
    }
  }
  return array[Math.floor(random() * array.length)];
};

/** A number from a range string ("5-10"), or a fractional count ("1.5": 1, and 2 half of the time). */
export const getNumberInRange = (random: Random, r: string): number => {
  if (typeof r !== "string") {
    return 0;
  }
  if (!Number.isNaN(+r)) return ~~r + +P(random, +r - ~~r);
  const sign = r[0] === "-" ? -1 : 1;
  if (Number.isNaN(+r[0])) r = r.slice(1);
  const range = r.includes("-") ? r.split("-") : null;
  if (!range) {
    return 0;
  }
  const count = rand(random, parseFloat(range[0]) * sign, +parseFloat(range[1]));
  if (Number.isNaN(count) || count < 0) {
    return 0;
  }
  return count;
};

/** The arithmetic mean (d3's `mean`, for non-empty arrays of numbers). */
export const mean = (values: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
};

/** The index of the least element by a comparator (d3's `leastIndex`); undefined for an empty array. */
export const leastIndex = <T>(values: readonly T[], compare: (a: T, b: T) => number): number | undefined => {
  if (!values.length) return undefined;
  let best = 0;
  for (let i = 1; i < values.length; i++) if (compare(values[i], values[best]) < 0) best = i;
  return best;
};

// ---- more of Azgaar's helpers, for the physical steps (#4)

/** A random number from a normal distribution, clamped and rounded (Azgaar's `gauss`, with d3's
 * `randomNormal`: the Marsaglia polar method, written out here). */
export const gauss = (random: Random, expected = 100, deviation = 30, min = 0, max = 300, round = 0) => {
  let x: number, y: number, r: number;
  do {
    x = random() * 2 - 1;
    y = random() * 2 - 1;
    r = x * x + y * y;
  } while (!r || r > 1);
  return rn(minmax(expected + deviation * y * Math.sqrt((-2 * Math.log(r)) / r), min, max), round);
};

/** Normalize a number within a range to 0–1. */
export const normalize = (val: number, min: number, max: number) => minmax((val - min) / (max - min), 0, 1);

/** Linear interpolation. */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const unique = <T>(array: T[]): T[] => [...new Set(array)];

export const TYPED_ARRAY_MAX = { INT8: 127, UINT8: 255, UINT16: 65535, UINT32: 4294967295 };

/** The sum of the values (d3's `sum`). */
export const sum = (values: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < values.length; i++) s += values[i];
  return s;
};

/** The least value, optionally of an accessor (d3's `min`); undefined for no values. */
export const min = <T>(values: readonly T[], accessor?: (v: T) => number): number | undefined => {
  let m: number | undefined;
  for (const v of values) {
    const n = accessor ? accessor(v) : (v as unknown as number);
    if (n != null && !Number.isNaN(n) && (m === undefined || n < m)) m = n;
  }
  return m;
};

/** The signed area of a polygon (d3's `polygonArea`). */
export const polygonArea = (polygon: Point[]): number => {
  let i = -1;
  const n = polygon.length;
  let a: Point;
  let b = polygon[n - 1];
  let area = 0;
  while (++i < n) {
    a = b;
    b = polygon[i];
    area += a[1] * b[0] - a[0] * b[1];
  }
  return area / 2;
};

/** Squared distance between two points. */
export const distanceSquared = ([x1, y1]: Point, [x2, y2]: Point) => (x1 - x2) ** 2 + (y1 - y2) ** 2;

/** A polygon clipped to the map rectangle (Azgaar's `clipPoly`, with Sutherland–Hodgman clipping as in
 * lineclip's `clipPolygon`, by Vladimir Agafonkin, ISC). */
export const clipPoly = (points: Point[], width: number, height: number): Point[] => {
  if (points.length < 2) return points;
  const bbox = [0, 0, width, height];
  const bitCode = (p: Point) => {
    let code = 0;
    if (p[0] < bbox[0]) code |= 1;
    else if (p[0] > bbox[2]) code |= 2;
    if (p[1] < bbox[1]) code |= 4;
    else if (p[1] > bbox[3]) code |= 8;
    return code;
  };
  const intersect = (a: Point, b: Point, edge: number): Point =>
    edge & 8 ? [a[0] + ((b[0] - a[0]) * (bbox[3] - a[1])) / (b[1] - a[1]), bbox[3]]
      : edge & 4 ? [a[0] + ((b[0] - a[0]) * (bbox[1] - a[1])) / (b[1] - a[1]), bbox[1]]
        : edge & 2 ? [bbox[2], a[1] + ((b[1] - a[1]) * (bbox[2] - a[0])) / (b[0] - a[0])]
          : [bbox[0], a[1] + ((b[1] - a[1]) * (bbox[0] - a[0])) / (b[0] - a[0])];
  let result: Point[] = [];
  for (let edge = 1; edge <= 8; edge *= 2) {
    result = [];
    let prev = points[points.length - 1];
    let prevInside = !(bitCode(prev) & edge);
    for (const p of points) {
      const inside = !(bitCode(p) & edge);
      if (inside !== prevInside) result.push(intersect(prev, p, edge));
      if (inside) result.push(p);
      prev = p;
      prevInside = inside;
    }
    points = result;
    if (!points.length) break;
  }
  return result;
};

/** A min-priority queue: what Azgaar's code takes from its FlatQueue (push with a priority, pop the lowest,
 * `length`). Written for Zyx Maps as a plain binary heap. */
export class PriorityQueue<T> {
  private items: T[] = [];
  private priorities: number[] = [];
  get length() { return this.items.length; }
  push(item: T, priority: number): void {
    const { items, priorities } = this;
    let i = items.length;
    items.push(item); priorities.push(priority);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (priorities[parent] <= priority) break;
      items[i] = items[parent]; priorities[i] = priorities[parent];
      i = parent;
    }
    items[i] = item; priorities[i] = priority;
  }
  /** The item with the lowest priority; check `length` first */
  pop(): T {
    const { items, priorities } = this;
    const top = items[0];
    const lastItem = items.pop()!, last = priorities.pop()!;
    const n = items.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = -1, mp = last;
        if (l < n && priorities[l] < mp) { m = l; mp = priorities[l]; }
        if (r < n && priorities[r] < mp) { m = r; mp = priorities[r]; }
        if (m < 0) break;
        items[i] = items[m]; priorities[i] = priorities[m];
        i = m;
      }
      items[i] = lastItem; priorities[i] = last;
    }
    return top;
  }
}
