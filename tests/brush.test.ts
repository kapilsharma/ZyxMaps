// The land and water brush (slice 3.3): polygon operations on shapes, and the text edits they make.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { strokeShape, paint, outlineArea } from "../src/engine/geometry/brush.ts";
import { paintFeatures } from "../src/engine/format/featureEdit.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";

const read = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, p), "utf8").replace(/\r\n/g, "\n");
const THETTANA = read("fixtures/TestMaps/Handmade/thettana.zyxm");
const valid = (t: string) => assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);
const square = (x: number, y: number, s: number) => [x, y, x + s, y, x + s, y + s, x, y + s];
const model = (t: string) => buildModel(parse(t).doc);
const ok = (r: { text: string } | { refused: string }) => { assert.ok("text" in r, "refused: " + ("refused" in r ? r.refused : "")); return (r as { text: string }).text; };

test("a stroke is a round brush: a click is a disc, a drag a capsule", () => {
  const dot = strokeShape([100, 100], 10);
  assert.equal(dot.length, 1);
  assert.ok(Math.abs(outlineArea(dot[0][0].flat()) - Math.PI * 100) < 20);
  const line = strokeShape([0, 0, 50, 0, 100, 0], 10);
  assert.equal(line.length, 1);
  const a = outlineArea(line[0][0].flat()); assert.ok(a > 2000 && a < 2400, String(a)); // 100 x 20 plus two half discs
});

test("nothing is painted past the edge of the map", () => {
  const t = ok(paintFeatures(THETTANA, model(THETTANA).features, "land", [3500, 10, 3600, 10], 40, [4096, 2048]));
  valid(t);
  assert.ok(model(t).features.find((f) => f.id === "landmass_1")!.points.every((v, i) => i % 2 ? v >= 0 : true));
  assert.ok("refused" in paintFeatures(THETTANA, model(THETTANA).features, "land", [-500, -500], 40, [4096, 2048]));
});

test("add joins the shapes a stroke touches; the largest keeps its id", () => {
  const r = paint([{ id: "big", points: square(0, 0, 100) }, { id: "small", points: square(130, 0, 20) }, { id: "far", points: square(500, 500, 10) }], strokeShape([90, 10, 140, 10], 8), "add");
  assert.deepEqual([...r.changed.keys()], ["big"]);
  assert.deepEqual(r.removed, ["small"]);
  assert.equal(r.created.length, 0);
  const p = r.changed.get("big")!;
  assert.ok(pointInPolygon(145, 15, p) && pointInPolygon(50, 50, p) && pointInPolygon(115, 10, p));
});

test("erase cuts a shape; cut in two, the larger piece keeps the id; a hole inside is returned", () => {
  const cut = paint([{ id: "land", points: square(0, 0, 100) }], strokeShape([30, -20, 30, 120], 5), "erase");
  assert.equal(cut.created.length, 1);
  assert.ok(outlineArea(cut.changed.get("land")!) > outlineArea(cut.created[0]));
  const hole = paint([{ id: "land", points: square(0, 0, 100) }], strokeShape([50, 50], 10), "erase");
  assert.equal(hole.holes.length, 1);
  assert.ok(pointInPolygon(50, 50, hole.holes[0]));
});

test("painting land in open sea makes a new landmass; water inside it makes a lake", () => {
  let t = ok(paintFeatures(THETTANA, model(THETTANA).features, "land", [3500, 1400, 3600, 1400], 40));
  assert.match(t, /\n  landmass_1 is landmass\(\):\n    /);
  valid(t);
  t = ok(paintFeatures(t, model(t).features, "water", [3550, 1400], 15));
  assert.match(t, /\n  lake_1 is sea\(kind=lake\):\n    /);
  valid(t);
  const m = model(t); const island = m.features.find((f) => f.id === "landmass_1")!; const lake = m.features.find((f) => f.id === "lake_1")!;
  assert.ok(pointInPolygon(3550, 1400, island.points) && pointInPolygon(3550, 1400, lake.points));
  // painting land again over the lake fills it in
  t = ok(paintFeatures(t, m.features, "land", [3550, 1400], 25));
  assert.doesNotMatch(t, /lake_1 is/);
  valid(t);
});

test("painting land from a coast out to sea grows that landmass; only its block of points changes", () => {
  const m = model(THETTANA); const vell = m.features.find((f) => f.id === "cape_vell")!;
  const t = ok(paintFeatures(THETTANA, m.features, "land", [2040, 420, 2090, 420], 12));
  const v2 = model(t).features.find((f) => f.id === "cape_vell")!;
  assert.ok(outlineArea(v2.points) > outlineArea(vell.points) * 1.2);
  assert.ok(pointInPolygon(2085, 420, v2.points));
  const before = THETTANA.split("\n"), after = t.split("\n");
  assert.equal(after.slice(0, after.findIndex((l) => l.includes("cape_vell is"))).join("\n"), before.slice(0, before.findIndex((l) => l.includes("cape_vell is"))).join("\n"));
  valid(t);
});

test("erasing a generated landmass writes an override; nothing to erase is refused", async () => {
  const { generate, withGenerated } = await import("../src/engine/generate/pipeline.ts");
  const INTENT = read("fixtures/TestMaps/Intent/intent-world.zyxm");
  const m = model(INTENT); const mm = withGenerated(m, generate(m));
  const gl = mm.features.filter((f) => f.type === "landmass" && f.section === "generated").sort((a, b) => outlineArea(b.points) - outlineArea(a.points))[0];
  const [x, y] = [gl.points[0], gl.points[1]];
  const t = ok(paintFeatures(INTENT, mm.features, "water", [x, y], 20));
  assert.ok(t.includes(`edit ${gl.id}(at="`), "an override of " + gl.id);
  valid(t);
  assert.ok("refused" in paintFeatures(INTENT, mm.features, "water", [5, 5], 3));
});

test("forest brush joins forests; clearing cuts them", () => {
  const t0 = ok(paintFeatures(THETTANA, model(THETTANA).features, "forest", [1300, 500, 1340, 500], 20));
  assert.match(t0, /forest_1 is forest\(\):/);
  valid(t0);
  const t1 = ok(paintFeatures(t0, model(t0).features, "clear-forest", [1300, 500], 30));
  valid(t1);
});

test("a small drawn island keeps the generated world around it", async () => {
  const { generate } = await import("../src/engine/generate/pipeline.ts");
  const INTENT = read("fixtures/TestMaps/Intent/intent-world.zyxm");
  const before = generate(model(INTENT)).features.filter((f) => f.type === "landmass").length;
  const t = ok(paintFeatures(INTENT, model(INTENT).features, "land", [200, 200], 30));
  const after = generate(model(t)).features.filter((f) => f.type === "landmass").length;
  assert.ok(after >= before - 1, `${before} generated landmasses, then ${after}`);
});

test("a long wiggly stroke writes few points, none repeated (a forest painted in the vault had 100, 0.2 apart)", () => {
  const stroke: number[] = []; for (let i = 0; i <= 200; i++) stroke.push(1000 + i * 0.5, 1000 + 3 * Math.sin(i / 8));
  const t = ok(paintFeatures(THETTANA, model(THETTANA).features, "forest", stroke, 6, [4096, 2048]));
  const f = model(t).features.find((x) => x.id === "forest_1")!;
  assert.ok(f.points.length / 2 < 60, `${f.points.length / 2} points`);
  for (let i = 2; i < f.points.length; i += 2) assert.ok(f.points[i] !== f.points[i - 2] || f.points[i + 1] !== f.points[i - 1], "no repeated point");
});

test("deleting the last feature of a layer keeps the file valid, and the layer can be used again", async () => {
  const { deleteFeature, addToLayer } = await import("../src/engine/format/edit.ts");
  const t = deleteFeature(THETTANA, "wreck");
  assert.match(t, /\nstory is layer\(locked=yes\)\n/); valid(t);
  const back = addToLayer(t, "story", ['wreck is marker(icon=skull, x=2580, y=690, text="Wreck of the Morrow", note=[[Book 1 - Chapter 3]])']);
  assert.equal(back, THETTANA);
});

test("features in a locked layer are never changed on the map", async () => {
  const { deleteFeatureOnMap, moveFeature } = await import("../src/engine/format/featureEdit.ts");
  const wreck = model(THETTANA).features.find((f) => f.id === "wreck")!;
  assert.equal(wreck.locked, true);
  assert.ok("refused" in deleteFeatureOnMap(THETTANA, wreck)); assert.ok("refused" in moveFeature(THETTANA, wreck, 5, 5));
});
