import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel, labelPoint } from "../src/engine/model/map.ts";

const DIR = path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana");
const load = (f: string) => buildModel(parse(fs.readFileSync(path.join(DIR, f), "utf8")).doc);

test("thettana: header, layers, features and submaps", () => {
  const m = load("thettana.zyxm");
  assert.equal(m.name, "Thettana"); assert.equal(m.level, "world"); assert.equal(m.width, 4096); assert.equal(m.height, 2048);
  assert.equal(m.intent.length, 4);
  assert.deepEqual(m.layers.map((l) => l.name), ["terrain", "water", "political", "labels", "story", "journeys"]); // journeys: M5
  assert.equal(m.layers.find((l) => l.name === "story")!.locked, true);
  const aurelan = m.features.find((f) => f.id === "aurelan")!;
  assert.equal(aurelan.kind, "area"); assert.equal(aurelan.label, "Aurelan"); assert.equal(aurelan.note, "Aurelan"); assert.ok(aurelan.points.length > 400);
  const zyx = m.features.find((f) => f.id === "zyx")!;
  assert.equal(zyx.kind, "point"); assert.equal(zyx.rank, 2);
  assert.equal(m.features.find((f) => f.id === "silverrun")!.rank, 3);
  assert.equal(m.features.find((f) => f.id === "aurel")!.rank, 1);
  assert.equal(m.features.find((f) => f.id === "vell_port")!.kind, "none"); // to be generated
  assert.ok(!m.features.some((f) => f.attrs.count)); // generate lines are not features
  assert.deepEqual(m.submaps.map((s) => s.map), ["cities/zyx"]);
  assert.equal(m.features.filter((f) => f.type === "label").map((f) => f.label).join("|"), "Inner Sea|Sea of Storms|The Long Ocean");
});

test("zyx city: parent, inherited outlines and an override", () => {
  const m = load("cities/zyx.zyxm");
  assert.equal(m.parent, "thettana"); assert.deepEqual(m.area, [1179, 602, 64, 40]);
  const coast = m.features.find((f) => f.id === "inherited.aurelan")!; // refreshed from Thettana in M4 (slice 4.5)
  assert.equal(coast.section, "inherited"); assert.equal(coast.kind, "area");
  assert.equal(m.features.find((f) => f.id === "market")!.label, "Saltmarket");
});

test("overrides: delete removes, edit changes", () => {
  const t = "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nl is layer():\n  a is settlement(name=\"A\", x=1, y=2)\n  b is settlement(name=\"B\", x=3, y=4)\n\noverrides:\n  edit a(name=\"Ay\", x=5)\n  delete b\n";
  const m = buildModel(parse(t).doc);
  assert.deepEqual(m.features.map((f) => [f.id, f.label, f.points]), [["a", "Ay", [5, 2]]]);
});

test("label point of a square is its centre", () => {
  assert.deepEqual(labelPoint({ kind: "area", points: [0, 0, 10, 0, 10, 10, 0, 10] } as never), [5, 5]);
});

test("labels of concave areas sit inside the land", async () => {
  const { pointInPolygon } = await import("../src/engine/geometry/polygon.ts");
  const aurelan = load("thettana.zyxm").features.find((f) => f.id === "aurelan")!;
  const [x, y] = labelPoint(aurelan)!;
  assert.ok(pointInPolygon(x, y, aurelan.points), `label at ${x},${y} is outside Aurelan`);
});

test("outline runs skip edges on the map border", async () => {
  const { outlineRuns } = await import("../src/engine/geometry/polygon.ts");
  // a square touching the left and top border: only the right and bottom edges are coast
  assert.deepEqual(outlineRuns([0, 0, 10, 0, 10, 10, 0, 10], 100, 100), [[10, 0, 10, 10, 0, 10]]);
  assert.deepEqual(outlineRuns([1, 1, 2, 1, 2, 2], 100, 100), [[1, 1, 2, 1, 2, 2, 1, 1]]);
});
