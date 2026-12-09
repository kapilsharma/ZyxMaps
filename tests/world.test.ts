// World generation adapted from Azgaar's Fantasy Map Generator (ADR 0009, issue #3): the grid, the
// heightmap with all of its world types, and a world type picked from the seed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, isRandomWorld } from "../src/engine/generate/pipeline.ts";
import { deserializeResult, serializeResult, toResult } from "../src/engine/generate/result.ts";
import { WORLD_TYPES, heightmapTemplates, worldHeights, worldTypeFor } from "../src/engine/generate/world/index.ts";
import { Lattice } from "../src/engine/generate/world/lattice.ts";

const landShare = (h: Uint8Array) => { let n = 0; for (const v of h) if (v >= 20) n++; return n / h.length; };
const map = (body: string, front = "") => buildModel(check(`---\nzyxm: 0.1\nname: W\nlevel: world\nseed: 11\nsize: 4096 x 2048\n${front}---\n\n${body}`).doc);

test("all fourteen of Azgaar's world types", () => {
  assert.deepEqual(WORLD_TYPES, ["volcano", "highIsland", "lowIsland", "continents", "archipelago", "atoll", "mediterranean", "peninsula", "pangea", "isthmus", "shattered", "taklamakan", "oldWorld", "fractious"]);
  for (const t of WORLD_TYPES) {
    const w = worldHeights(4096, 2048, 10000, 7, t);
    assert.equal(w.type, t);
    assert.ok(w.grid.graph.n > 9500 && w.grid.graph.n < 10500, `${t}: about 10,000 cells (${w.grid.graph.n})`);
    const land = landShare(w.heights);
    assert.ok(land > 0.01 && land < 0.97, `${t}: some land and some sea (${(land * 100).toFixed(0)} % land)`);
  }
  // the kinds differ as their names say
  assert.ok(landShare(worldHeights(4096, 2048, 10000, 7, "atoll").heights) < 0.1, "an atoll is mostly sea");
  assert.ok(landShare(worldHeights(4096, 2048, 10000, 7, "taklamakan").heights) > 0.7, "a taklamakan is mostly land");
});

test("the grid keeps Azgaar's cell order, so a cell is found by its lattice slot", () => {
  const { grid } = worldHeights(4096, 2048, 10000, 3, "continents");
  assert.equal(grid.cellsX * grid.cellsY, grid.graph.n);
  for (const [x, y] of [[10, 10], [2048, 1024], [4000, 2000], [1234.5, 777.7]]) {
    const slot = Lattice.findSlot(x, y, grid);
    const [px, py] = grid.points[slot];
    assert.ok(Math.abs(px - x) < grid.spacing * 1.5 && Math.abs(py - y) < grid.spacing * 1.5, `slot ${slot} is near ${x},${y}`);
    assert.equal(grid.graph.x[slot], px); assert.equal(grid.graph.y[slot], py);
  }
});

test("deterministic: the same seed and type give the same heights; another seed another world", () => {
  const a = worldHeights(4096, 2048, 10000, 42, "archipelago").heights, b = worldHeights(4096, 2048, 10000, 42, "archipelago").heights;
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, worldHeights(4096, 2048, 10000, 43, "archipelago").heights);
});

test("Math.random is never used (ADR 0005)", () => {
  const real = Math.random;
  Math.random = () => { throw new Error("Math.random was called"); };
  try { for (const t of WORLD_TYPES) worldHeights(2048, 1024, 2000, 5, t); } finally { Math.random = real; }
});

test("the world type is picked from the seed with Azgaar's weights", () => {
  const counts: Record<string, number> = {};
  const N = 4000;
  for (let s = 1; s <= N; s++) { const t = worldTypeFor(s); counts[t] = (counts[t] ?? 0) + 1; }
  const total = Object.values(heightmapTemplates).reduce((a, t) => a + t.probability, 0);
  for (const [id, t] of Object.entries(heightmapTemplates)) {
    const expected = t.probability / total, got = (counts[id] ?? 0) / N;
    assert.ok(Math.abs(got - expected) < 0.025, `${id}: ${(got * 100).toFixed(1)} % (expected ${(expected * 100).toFixed(1)} %)`);
  }
  assert.equal(worldTypeFor(1, "atoll"), "atoll", "a type that is asked for wins");
  assert.equal(worldTypeFor(9, "not-a-type"), worldTypeFor(9), "an unknown type: picked from the seed");
});

test("a map that asks for no land of its own is a random world; one that does keeps its land", () => {
  assert.equal(isRandomWorld(map("water is layer():\n  generate river(count=10)\n")), true);
  assert.equal(isRandomWorld(map("terrain is layer():\n  home is landmass(name=\"Home\", size=large)\n")), false);
  assert.equal(isRandomWorld(map("terrain is layer():\n  generate landmass(count=3)\n")), false);
  assert.equal(isRandomWorld(map("", "")), true);
  const city = buildModel(check("---\nzyxm: 0.1\nname: C\nlevel: city\nseed: 1\nsize: 2560 x 1600\n---\n").doc);
  assert.equal(isRandomWorld(city), false, "cities have their own generator");
});

test("a random world through the whole pipeline: its type is in the result and the cache", () => {
  const m = map("water is layer():\n  generate river(count=10)\n\npolitical is layer():\n  generate settlement(count=10, kind=village)\n");
  const g = generate(m, { worldType: "archipelago" });
  assert.equal(g.worldType, "archipelago");
  assert.ok(g.features.filter((f) => f.type === "landmass").length >= 5, "an archipelago has many islands");
  assert.ok(g.features.some((f) => f.type === "settlement"), "settlements on it");
  const back = deserializeResult(serializeResult(toResult(g)), g.version)!;
  assert.equal(back.worldType, "archipelago");
  assert.equal(generate(m).worldType, worldTypeFor(11), "by default the seed picks it");
});

// ---- the physical steps (#4): features and lakes, climate, the packed graph, rivers, biomes
import { generateWorld } from "../src/engine/generate/world/index.ts";
import { cellPolygon } from "../src/engine/generate/graph.ts";

test("physical world: Math.random is never used, and the same seed gives the same world", () => {
  const real = Math.random;
  Math.random = () => { throw new Error("Math.random was called"); };
  let a, b;
  try { a = generateWorld(4096, 2048, 10000, 21, "continents"); b = generateWorld(4096, 2048, 10000, 21, "continents"); } finally { Math.random = real; }
  assert.deepEqual(a.engine.h, b.engine.h);
  assert.deepEqual(a.engine.water.rivers.map((r) => r.points), b.engine.water.rivers.map((r) => r.points));
  assert.deepEqual(a.world.options.climate, b.world.options.climate);
});

test("physical world: every type gets land outlines, lakes, rivers and biomes that make sense", () => {
  for (const t of WORLD_TYPES) {
    const { world: w, engine: e } = generateWorld(4096, 2048, 10000, 5, t);
    const { cells, features } = w.pack;
    assert.ok(e.lands.length > 0, `${t}: land`);
    // every pack cell belongs to a feature of its kind
    for (let i = 0; i < cells.i.length; i++) {
      const f = features[cells.f[i]];
      assert.ok(f && (f.land === cells.h[i] >= 20), `${t}: cell ${i} in a feature of its kind`);
    }
    // rivers: at least a few, each widening from source to mouth, flowing through neighbouring cells
    assert.ok(e.water.rivers.length >= 5, `${t}: rivers (${e.water.rivers.length})`);
    for (const r of w.pack.rivers) {
      const land = r.cells.filter((c) => c >= 0);
      // a river steps to a neighbouring cell, except through a lake, which it leaves from its outlet (as in Azgaar's)
      for (let k = 1; k < land.length; k++) assert.ok(cells.c[land[k - 1]].includes(land[k]) || cells.h[land[k - 1]] < 20 || cells.h[land[k]] < 20, `${t}: river ${r.i} steps to a neighbour`);
      assert.ok(r.discharge > 0, `${t}: river ${r.i} carries water`);
    }
    for (const r of e.water.rivers) assert.ok(r.widths[r.widths.length - 1] >= r.widths[0], `${t}: a river is no narrower at its mouth`);
    // biomes: water on water, glaciers only where it is freezing
    for (let i = 0; i < cells.i.length; i++) {
      if (cells.h[i] < 20) assert.equal(cells.biome[i], 0, `${t}: marine biome on water`);
      if (cells.biome[i] === 11) assert.ok(w.grid.cells.temp[cells.g[i]] < -5, `${t}: a glacier is freezing`);
    }
    // the packed graph as our cell graph: every polygon turned the same way, as our coast tracing needs
    for (let i = 0; i < e.graph.n; i += 37) {
      const p = cellPolygon(e.graph, i); let a = 0;
      for (let k = 0; k < p.length; k += 2) { const j = (k + 2) % p.length; a += p[k] * p[j + 1] - p[j] * p[k + 1]; }
      assert.ok(a > 0, `${t}: cell ${i} runs the same way as ours`);
    }
  }
});

test("physical world: colder toward the poles and up high, as Azgaar's temperature model has it", () => {
  const { world: w } = generateWorld(4096, 2048, 10000, 8, "pangea");
  const { temp, h } = w.grid.cells; const { cellsX, cellsY } = w.grid;
  const rowMean = (row: number) => { let s = 0, n = 0; for (let x = 0; x < cellsX; x++) { const i = row * cellsX + x; if (h[i] < 20) { s += temp[i]; n++; } } return n ? s / n : NaN; };
  const lat = (row: number) => w.options.geography.coordinates.latN - (row / cellsY) * w.options.geography.coordinates.latT;
  const equatorRow = Math.max(0, Math.min(cellsY - 1, Math.round(((w.options.geography.coordinates.latN - 0) / w.options.geography.coordinates.latT) * cellsY)));
  const poleRow = Math.abs(lat(0)) > Math.abs(lat(cellsY - 1)) ? 0 : cellsY - 1;
  if (Math.abs(lat(poleRow)) > 30) assert.ok(rowMean(poleRow) < rowMean(equatorRow), "the pole side is colder at sea level");
  let high = -1; for (let i = 0; i < h.length; i++) if (high < 0 || h[i] > h[high]) high = i;
  const row = Math.floor(high / cellsX); assert.ok(temp[high] <= rowMean(row), "the highest peak is no warmer than the sea on its row");
});
