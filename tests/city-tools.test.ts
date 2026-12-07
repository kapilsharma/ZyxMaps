// M3 tools on Zoey Nyxx's city (CLAUDE.md: both test maps every milestone): districts painted with the
// brush, streets and walls, stamps and labels; the coast inherited from Thettana stays read-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addLabel, addLine, addStamps, paintFeatures } from "../src/engine/format/featureEdit.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";

const ZYX = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/cities/zyx.zyxm"), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
const errors = (t: string) => check(t).problems.filter((p) => p.severity === "error");

test("Zoey Nyxx's city: districts, streets, a wall, stamps and labels make a valid file", () => {
  assert.deepEqual(errors(ZYX), []);
  // Old Town grows east; a new district is painted on the south bank
  let t = (paintFeatures(ZYX, model(ZYX).features, "district", [1200, 300, 1300, 300], 60, [2560, 1600]) as { text: string }).text;
  const old = model(t).features.find((f) => f.id === "old_town")!;
  assert.ok(old.points.some((v, i) => i % 2 === 0 && v > 1250), "Old Town reaches further east");
  t = (paintFeatures(t, model(t).features, "district", [600, 1200, 800, 1250], 80, [2560, 1600]) as { text: string }).text;
  assert.match(t, /\n  district_1 is district\(\):\n/);
  t = addLine(t, "road", [700, 300, 900, 320, 1100, 340], [["kind", "street"]]).text;
  assert.match(t, /\nstreets is layer\(\):[\s\S]*\n  road_1 is road\(kind=street\):\n/, "a street goes into the streets layer");
  t = addLine(t, "wall", [650, 60, 1260, 60, 1260, 560]).text;
  assert.match(t, /\nstreets is layer\(\):[\s\S]*\n  wall_1 is wall\(\):\n/);
  t = (addStamps(t, model(t).features, "tree", undefined, 12, [400, 900, 420, 930, 450, 910]) as { text: string }).text;
  t = addLabel(t, "Bridge Street", [700, 300, 900, 320, 1100, 340]).text;
  assert.deepEqual(errors(t), []);
});

test("the coast inherited from Thettana is read-only: painting water does not cut it", () => {
  const r = paintFeatures(ZYX, model(ZYX).features, "water", [1300, 600], 50, [2560, 1600]);
  assert.ok("refused" in r, "nothing of the author's own to erase there");
});
