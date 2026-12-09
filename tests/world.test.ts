// World generation adapted from Azgaar's Fantasy Map Generator (ADR 0009, issue #3): the grid, the
// heightmap with all of its world types, and a world type picked from the seed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, isRandomWorld, withGenerated } from "../src/engine/generate/pipeline.ts";
import { MARKER_ICONS, MARKER_KINDS } from "../src/engine/format/validator.ts";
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

// --- #5: population, cultures and names ---

test("people: the same seed gives the same cultures and names, and every culture speaks a shipped base", async () => {
  const { ALL_BASES } = await import("../src/engine/generate/world/names.ts");
  const ids = new Set(ALL_BASES.map((b) => b.id));
  const a = generateWorld(4096, 2048, 10000, 33, "continents"), b = generateWorld(4096, 2048, 10000, 33, "continents");
  assert.deepEqual(a.world.pack.cultures, b.world.pack.cultures);
  assert.deepEqual(a.world.pack.rivers.map((r) => r.name), b.world.pack.rivers.map((r) => r.name));
  assert.deepEqual(a.world.pack.features.map((f) => f?.name), b.world.pack.features.map((f) => f?.name));
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const { world: w } = generateWorld(4096, 2048, 8000, seed);
    const { cultures, cells } = w.pack;
    assert.equal(cultures[0].name, "Wildlands");
    assert.ok(cultures.length >= 2 && cultures.length - 1 <= w.options.cultures.limit, `seed ${seed}: ${cultures.length - 1} cultures, limit ${w.options.cultures.limit}`);
    assert.equal(new Set(cultures.map((c) => c.name)).size, cultures.length, `seed ${seed}: culture names are unique`);
    for (const c of cultures) {
      assert.ok(ids.has(c.base), `seed ${seed}: ${c.name} speaks ${c.base}, which is not shipped`);
      if (!c.i) continue;
      assert.ok(cells.h[c.center!] >= 20 && cells.s[c.center!] > 0, `seed ${seed}: ${c.name}'s centre is on habitable land`);
    }
    for (let i = 0; i < cells.i.length; i++) {
      if (cells.culture[i]) assert.ok(cells.pop[i] > 0 && cells.h[i] >= 20, `seed ${seed}: cell ${i} has a culture but no people`);
    }
    const named = [...w.pack.rivers.map((r) => r.name), ...w.pack.features.filter((f) => f && f.type !== "ocean").map((f) => f.name)];
    assert.ok(named.every((n) => typeof n === "string" && n.length >= 2), `seed ${seed}: every river, lake and island has a name`);
  }
});

test("people: the name lists built on other authors' invented languages are not shipped", async () => {
  const { ALL_BASES } = await import("../src/engine/generate/world/names.ts");
  const { getDefault, CULTURE_SETS } = await import("../src/engine/generate/world/culture-sets.ts");
  const excluded = ["quenya", "sindarin", "dwarven", "orc", "dothraki", "valyrian", "dovahzul"];
  assert.deepEqual(ALL_BASES.filter((b) => excluded.includes(b.id)).map((b) => b.id), []);
  assert.equal(ALL_BASES.length, 73 + 6, "Azgaar's 80 lists less 7, and Zyx Maps' own 6");
  const { world: w } = generateWorld(2048, 1024, 3000, 4, "continents");
  const canon = ["Quenian", "Eldar", "Khazadur", "Durinn", "Uruk", "Ugluk", "Anor", "Rohand", "Dulandir", "Valyr", "Khalasar", "Aj'Snaga"];
  const ids = new Set(ALL_BASES.map((b) => b.id));
  for (const set of Object.keys(CULTURE_SETS)) {
    for (const c of getDefault(w, () => 0.5, set, 10)) {
      assert.ok(ids.has(c.base), `${set}: ${c.name} speaks ${c.base}, which is not shipped`);
      assert.ok(!canon.includes(c.name), `${set}: ${c.name} is a name from another author's world`);
    }
  }
});

test("people: a random world's islands, lakes, rivers and towns get names in their culture's tongue", () => {
  const m = map("");
  const g = generate(m);
  const given = [...g.names.values()];
  assert.ok(given.length > 50, `${given.length} names`);
  assert.equal(new Set(given.map((v) => v.name)).size, given.length, "no name is used twice");
  const cultures = new Set(g.cultures.list.map((c) => c.name));
  for (const v of given) assert.ok(cultures.has(v.culture) || v.culture === "Wildlands", `${v.name}: ${v.culture} is one of the world's cultures`);
  for (const f of g.features.filter((x) => ["landmass", "river", "settlement"].includes(x.type))) assert.ok(g.names.get(f.id)?.name, `${f.id} has a name`);
  const azgaar = g.features.filter((x) => x.type === "landmass" || x.type === "river" || (x.type === "sea" && x.attrs.kind === "lake"));
  for (const f of azgaar) assert.ok(!/^Isle of |^the |^Lake | Isle$/.test(g.names.get(f.id)!.name), `${g.names.get(f.id)!.name}: islands, lakes and rivers carry Azgaar's names, not the old patterns`);
});

// --- #6: towns, states and provinces ---

test("politics: towns, states and provinces fit together", () => {
  const groups = new Set(["capital", "city", "fort", "monastery", "caravanserai", "trading_post", "village", "hamlet", "town"]);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { world: w } = generateWorld(4096, 2048, 8000, seed);
    const { cells, burgs, states, provinces, features } = w.pack;
    const living = burgs.filter((b) => b.i);
    assert.ok(living.length > 20, `seed ${seed}: ${living.length} towns`);
    assert.equal(new Set(living.map((b) => b.cell)).size, living.length, `seed ${seed}: one town to a cell`);
    // Azgaar takes a name already used after 12 draws: a few repeat (the pipeline draws those again)
    assert.ok(new Set(living.map((b) => b.name)).size > living.length * 0.95, `seed ${seed}: town names are nearly all unique`);
    for (const b of living) {
      assert.ok(cells.h[b.cell] >= 20 && cells.culture[b.cell], `seed ${seed}: ${b.name} stands on peopled land`);
      assert.ok(groups.has(b.group!) && b.population! > 0 && b.name!.length >= 2, `seed ${seed}: ${b.name} has a group, people and a name`);
      assert.equal(b.state, cells.state[b.cell], `seed ${seed}: ${b.name} belongs to the state of its cell`);
      if (b.port) assert.ok(cells.harbor[b.cell] || cells.r[b.cell], `seed ${seed}: port ${b.name} is on a coast or a river`);
    }
    const capitals = living.filter((b) => b.capital);
    assert.equal(capitals.length, states.length - 1, `seed ${seed}: a capital for each state`);
    assert.equal(new Set(states.map((s) => s.name)).size, states.length, `seed ${seed}: state names are unique`);
    for (const s of states.filter((s) => s.i)) {
      assert.equal(cells.state[burgs[s.capital].cell], s.i, `seed ${seed}: ${s.name} holds its capital`);
      assert.ok(s.cells! > 0 && s.formName && s.fullName!.includes(s.formName), `seed ${seed}: ${s.fullName} has land and a form, named in its full name`);
    }
    for (let i = 0; i < cells.i.length; i++) {
      if (cells.h[i] < 20) continue;
      const p = cells.province[i];
      if (p) assert.equal(provinces[p].state, cells.state[i], `seed ${seed}: cell ${i}'s province is in its state`);
      else assert.ok(!states[cells.state[i]].provinces?.length, `seed ${seed}: cell ${i} of a state with provinces has one`);
    }
    for (const p of provinces.filter((p) => p?.i)) assert.ok(p.fullName.startsWith(p.name) && p.formName, `seed ${seed}: ${p.fullName}`);
    void features;
  }
});

test("politics: a random world gets Azgaar's towns, and states, provinces, cultures and religions of their own (ADR 0010)", () => {
  const g = generate(map(""));
  const ids = new Set(g.features.map((f) => f.id));
  const towns = g.features.filter((f) => f.type === "settlement");
  assert.ok(towns.length > 50, `${towns.length} towns`);
  for (const t of towns) {
    assert.ok(Number(t.attrs.population) > 0 && g.names.get(t.id)?.name, `${t.id} has people and a name`);
    if (t.attrs.state) assert.ok(ids.has(t.attrs.state), `${t.id}: its state ${t.attrs.state} is on the map`);
  }
  assert.ok(towns.some((t) => t.attrs.kind === "capital") && towns.some((t) => t.attrs.kind === "village") && towns.some((t) => t.attrs.port === "yes"), "capitals, villages and ports");
  for (const type of ["state", "province", "culture", "religion"]) {
    const realms = g.features.filter((f) => f.type === type);
    assert.ok(realms.length >= 2, `${realms.length} ${type} features`);
    assert.equal(new Set(realms.map((r) => r.id)).size, realms.length, `one feature per ${type}`);
    for (const r of realms) {
      assert.ok(r.kind === "area" && r.label && !g.names.has(r.id), `${r.id}: an area with its own name`);
      if (r.parts) assert.deepEqual(r.parts[0], r.points, `${r.id}: its points are its largest part`);
      for (const k of ["capital", "culture", "religion", "state", "origin"]) if (r.attrs[k]) assert.ok(ids.has(r.attrs[k]), `${r.id}: ${k}=${r.attrs[k]} is on the map`);
    }
  }
  const states = g.features.filter((f) => f.type === "state");
  assert.ok(states.every((s) => s.attrs["full-name"] && s.attrs["form-name"] && s.attrs.capital), "states have full names, forms and capitals");
  assert.ok(states.some((s) => s.parts && s.parts.length > 1), "a state in parts");
});

test("show: decides which generated kinds are drawn, and a feature's own display= wins", () => {
  const plain = map("");
  const g = generate(plain);
  const hidden = (m: ReturnType<typeof map>, type: string) => withGenerated(m, g).features.filter((f) => f.type === type).map((f) => f.hidden);
  assert.ok(hidden(plain, "state").every((h) => !h) && hidden(plain, "province").every((h) => h), "by default states are shown and provinces hidden");
  const shown = map("", "show: provinces, towns\n");
  assert.ok(hidden(shown, "province").every((h) => !h) && hidden(shown, "state").every((h) => h) && hidden(shown, "settlement").every((h) => !h), "show: lists what is drawn");
  const one = map("overrides:\n  edit generated.province.1(display=inline)\n");
  const p1 = withGenerated(one, g).features.find((f) => f.id === "generated.province.1");
  assert.equal(p1?.hidden, false, "display=inline on one province shows it");
});

// --- #7: routes, development, religions and markers ---

test("routes, religions and markers fit the world", () => {
  for (const seed of [1, 2, 3, 4]) {
    const { world: w } = generateWorld(4096, 2048, 8000, seed);
    const { cells, routes, religions, markers, burgs } = w.pack;
    assert.ok(routes.some((r) => r.group === "roads") && routes.some((r) => r.group === "trails"), `seed ${seed}: roads and trails`);
    for (const r of routes) {
      const path = r.points.map((p) => p[2]);
      for (let k = 1; k < path.length; k++) assert.ok(path[k] === path[k - 1] || cells.c[path[k - 1]].includes(path[k]), `seed ${seed}: route ${r.i} steps between neighbours`);
      if (r.group !== "searoutes") assert.ok(path.every((c) => cells.h[c] >= 20), `seed ${seed}: a ${r.group} route stays on land`);
    }
    // development: peopled land only, towns past the foragers
    for (let i = 0; i < cells.i.length; i++) {
      const d = cells.development[i];
      if (cells.h[i] < 20 || (!cells.pop[i] && !cells.burg[i])) assert.equal(d, 0, `seed ${seed}: cell ${i} has no people, no development`);
      else assert.ok(d >= (cells.burg[i] ? 5 : 1) && d <= 100, `seed ${seed}: cell ${i} development ${d}`);
    }
    // religions: a folk religion per culture or ancestry, organized ones and cults, heresies of organized ones
    assert.equal(religions[0].name, "No religion");
    const folk = religions.filter((r) => r.type === "Folk");
    const living = w.pack.cultures.filter((c) => c.i);
    const folkExpected = living.filter((c) => !c.ancestry).length + new Set(living.map((c) => c.ancestry).filter(Boolean)).size;
    assert.equal(folk.length, folkExpected, `seed ${seed}: one folk religion per culture, or per ancestry (all the elves share one)`);
    assert.ok(religions.some((r) => r.type === "Organized"), `seed ${seed}: an organized religion`);
    for (const r of religions.filter((r) => r.i)) {
      assert.ok(r.name && r.form && r.code, `seed ${seed}: religion ${r.i} has a name, a form and a code`);
      if (r.type === "Heresy") assert.equal(religions[r.origins![0]].type, "Organized", `seed ${seed}: ${r.name} breaks from an organized religion`);
    }
    for (let i = 0; i < cells.i.length; i++) if (cells.religion[i]) assert.ok(cells.culture[i], `seed ${seed}: cell ${i} has a religion but no people`);
    // markers: one to a cell, named, with a legend in plain text and no web links
    assert.ok(markers.length > 5, `seed ${seed}: ${markers.length} markers`);
    assert.equal(new Set(markers.map((m) => m.cell)).size, markers.length, `seed ${seed}: one marker to a cell`);
    for (const m of markers) assert.ok(m.name && m.note && !/<|https?:/.test(m.note), `seed ${seed}: ${m.type} "${m.name}": ${m.note}`);
    void burgs;
  }
});

test("routes and markers on a random world's map", () => {
  const g = generate(map(""));
  const roads = g.features.filter((f) => f.type === "road");
  const kinds = new Set(roads.map((r) => r.attrs.kind));
  assert.ok(kinds.has("road") && kinds.has("trail"), `road kinds: ${[...kinds].join(", ")}`);
  assert.ok(roads.every((r) => r.kind === "line" && r.points.length >= 4));
  const markers = g.features.filter((f) => f.type === "marker");
  assert.ok(markers.length > 5 && markers.every((m) => m.label && m.attrs.text && MARKER_KINDS.includes(m.attrs.kind) && MARKER_ICONS.includes(m.attrs.icon)), `${markers.length} markers with names, legends, kinds and icons`);
});
