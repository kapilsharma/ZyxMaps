// Sub-maps of generated worlds (ADR 0011, issue #12): a region is the world's part at finer detail, with the world's
// towns, roads, rivers and realms; a city starts from its town. Uses the generated test project, made in memory by
// tools/test-maps.ts (it is not in git).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { check } from "../src/engine/format/validator.ts";
import { buildModel, type MapModel } from "../src/engine/model/map.ts";
import { withGenerated } from "../src/engine/generate/pipeline.ts";
import { readSnapshot } from "../src/engine/lock.ts";
import { generateRegion } from "../src/engine/generate/region.ts";
import { isWorldRegion, parentPart } from "../src/engine/generate/parent-part.ts";
import { generateCity } from "../src/engine/generate/city.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";
import { testMaps } from "../tools/test-maps.ts";
import { inheritedUpToDate, newSubmapText, refreshInherited, roadEnds, townIn, type Area } from "../src/engine/submap.ts";

const MAPS = testMaps();
const read = (p: string) => MAPS.get(p)!;
const model = (t: string) => buildModel(parse(t).doc);
const locked = (p: string): MapModel => withGenerated(model(read(p)), readSnapshot(read(p.replace(/\.zyxm$/, ".locked.json")))!);
const WORLD = locked("thettana.zyxm");
const REGION_TEXT = read("regions/galsia.zyxm");
const AREA = model(REGION_TEXT).area as Area;

function region(seed?: number) {
  const m = model(seed === undefined ? REGION_TEXT : REGION_TEXT.replace(/^seed: \d+/m, `seed: ${seed}`));
  m.locked = false;
  return { m, res: generateRegion(m, parentPart(WORLD, m.area!, m.width, m.height)) };
}
const R = region();
const onLand = (fs2: { type: string; kind: string; points: number[]; parts?: number[][] }[], x: number, y: number) =>
  fs2.some((f) => f.type === "landmass" && (f.parts ?? [f.points]).some((p) => pointInPolygon(x, y, p))) && !fs2.some((f) => f.type === "sea" && pointInPolygon(x, y, f.points));

test("a region of Thettana is a world region; a region of a hand-drawn world is not", () => {
  assert.ok(isWorldRegion(model(REGION_TEXT), model(read("thettana.zyxm"))));
  const handmade = fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Handmade/thettana.zyxm"), "utf8");
  assert.ok(!isWorldRegion(model(REGION_TEXT), model(handmade)));
});

test("the region has the world's towns where they are on the world, each on land, with their names and facts", () => {
  const k = R.m.width / AREA[2];
  const towns = WORLD.features.filter((f) => f.type === "settlement" && f.points[0] > AREA[0] && f.points[0] < AREA[0] + AREA[2] && f.points[1] > AREA[1] && f.points[1] < AREA[1] + AREA[3]);
  assert.ok(towns.length > 30, `${towns.length} towns in the area`);
  for (const t of towns) {
    const r = R.res.features.find((f) => f.id === t.id);
    assert.ok(r, `${t.label} is in the region`);
    assert.equal(r!.label, t.label);
    assert.ok(Math.abs(r!.points[0] - (t.points[0] - AREA[0]) * k) < 0.1 && Math.abs(r!.points[1] - (t.points[1] - AREA[1]) * k) < 0.1, `${t.label} in the same place`);
    assert.deepEqual(r!.attrs, t.attrs);
    assert.ok(onLand(R.res.features, r!.points[0], r!.points[1]), `${t.label} is on land`);
  }
  assert.ok(R.res.features.some((f) => f.label === "Zyx"), "the world's rename of Orava to Zyx comes through");
});

test("the region has the world's states, rivers and roads, with their ids and names, and land shaded by height", () => {
  for (const type of ["state", "province", "culture", "religion"]) {
    const realms = R.res.features.filter((f) => f.type === type);
    assert.ok(realms.length > 0, `${type}s`);
    for (const f of realms) { const w = WORLD.features.find((x) => x.id === f.id)!; assert.equal(f.label, w.label); assert.equal(f.attrs.color, w.attrs.color); }
  }
  for (const type of ["river", "road"]) assert.ok(R.res.features.filter((f) => f.type === type).length > 5, `${type}s`);
  const rivers = R.res.features.filter((f) => f.type === "river" && f.widths);
  assert.ok(rivers.every((f) => f.widths!.length === f.points.length / 2), "each river point keeps its width");
  assert.ok(R.res.terrain.height.length > 2000, "land cells for shading");
  assert.ok(R.res.features.some((f) => f.type === "stamp"), "hills and mountains");
  assert.ok(R.res.features.find((f) => f.type === "landmass")!.label, "the land keeps its name");
});

test("the coast follows the world's within about half a world cell, at finer detail", () => {
  const S = Math.sqrt((4096 * 2048) / 10000) * (R.m.width / AREA[2]);
  const wl = parentPart(WORLD, AREA, R.m.width, R.m.height).features.filter((f) => f.type === "landmass");
  let miss = 0, n = 0;
  for (let x = S; x < R.m.width; x += S / 2) for (let y = S; y < R.m.height; y += S / 2) {
    n++;
    const here = onLand(R.res.features, x, y);
    const there = wl.some((f) => (f.parts ?? [f.points]).some((p) => pointInPolygon(x, y, p)));
    if (here !== there) miss++;
  }
  assert.ok(miss / n < 0.06, `${miss} of ${n} sample points differ`);
  const coast = R.res.features.filter((f) => f.type === "landmass").reduce((a, f) => a + f.points.length, 0);
  const parentCoast = wl.reduce((a, f) => a + (f.parts ?? [f.points]).reduce((b, p) => b + p.length, 0), 0);
  assert.ok(coast > parentCoast, `finer: ${coast / 2} points against ${parentCoast / 2}`);
});

test("the same seed gives the same region; another seed moves the coast's bends, not the towns", () => {
  const again = region();
  assert.deepEqual(again.res.features.map((f) => [f.id, f.points.length]), R.res.features.map((f) => [f.id, f.points.length]));
  const other = region(1234);
  const pos = (r: typeof R, id: string) => r.res.features.find((f) => f.id === id)!.points;
  const town = R.res.features.find((f) => f.type === "settlement")!;
  assert.deepEqual(pos(other, town.id), pos(R, town.id));
  assert.notDeepEqual(other.res.features.find((f) => f.type === "landmass")!.points, R.res.features.find((f) => f.type === "landmass")!.points);
});

test("a new region of a world copies no outlines; one of a hand-drawn world still does", () => {
  const t = newSubmapText(WORLD, AREA, { name: "Galsia", level: "region", parentLink: "thettana", childLink: "regions/galsia", seed: 1, fromWorld: true });
  assert.ok(!/inherited\(/.test(t));
  assert.match(t, /drawn from it at finer detail/);
  assert.equal(check(t).problems.filter((p) => p.severity === "error").length, 0);
  const plain = newSubmapText(WORLD, AREA, { name: "Galsia", level: "region", parentLink: "thettana", childLink: "regions/galsia", seed: 1 });
  assert.match(plain, /inherited\(/);
});

test("a city of a world's town takes the town, the roads that come in, and a start that fits the town", () => {
  const regionShown = withGenerated(model(REGION_TEXT), readSnapshot(read("regions/galsia.locked.json"))!);
  const cityText = read("cities/zyx.zyxm"); const cm = model(cityText);
  const town = townIn(regionShown, cm.area as Area)!;
  assert.equal(town.label, "Zyx");
  assert.match(cityText, /zyx is settlement\(|settlement_\d+ is settlement\(name="Zyx", kind=capital, x=[\d.]+, y=[\d.]+, population=\d+, port=yes, walls=yes.*display=none\)/);
  assert.match(cityText, /"Zyx, the capital of the [^"]+: about [\d,]+ people, a port, walled/);
  assert.match(cityText, /docks is district\(kind=harbour/);
  const ends = roadEnds(regionShown, cm.area as Area).length;
  assert.ok(ends >= 1);
  assert.match(cityText, new RegExp(`wall is wall\\(gates=${Math.min(8, ends)}\\)`));
  assert.equal(inheritedUpToDate(cityText, regionShown, cm.width), true, "the city is in step with its region");
  assert.equal(refreshInherited(cityText, regionShown, cm.width)!.changed, false);
  // generated: a wall, its middle near the town, a main road for each way in
  const res = generateCity(cm);
  const wall = res.features.find((f) => f.type === "wall") ?? null;
  const filledWall = [...res.filled.values()].find((x) => x.kind === "line");
  assert.ok(wall || filledWall, "a walled town has a wall");
  const tp = cm.features.find((f) => f.type === "settlement")!.points;
  const d = res.features.filter((f) => f.type === "district");
  assert.ok(d.some((f) => pointInPolygon(tp[0], tp[1], f.points) || Math.min(...Array.from({ length: f.points.length / 2 }, (_, i) => Math.hypot(f.points[2 * i] - tp[0], f.points[2 * i + 1] - tp[1]))) < cm.width * 0.1), "districts around the town");
});

test("a town without walls gets a city without a wall, unless the file asks for one", () => {
  const cityText = read("cities/zyx.zyxm").replace("walls=yes, ", "").replace(/\n {2}wall is wall\(gates=\d\)/, "");
  const res = generateCity(model(cityText));
  assert.ok(!res.features.some((f) => f.type === "wall"));
  const asked = generateCity(model(read("cities/zyx.zyxm").replace("walls=yes, ", "")));
  assert.ok([...asked.filled.values()].some((x) => x.kind === "line") || asked.features.some((f) => f.type === "wall"));
});
