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
