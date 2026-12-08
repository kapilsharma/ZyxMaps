// Journeys (M5, O4): routes through a map's places, and a character's journey across maps.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { journeys, routeStatement, stopsOf } from "../src/engine/journey.ts";
import { addToLayer } from "../src/engine/format/edit.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";

const read = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana", p), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
// the test maps carry Zoey's journey of Book 1 (slice 5.5): Aurel, Harrow, Zyx on Thettana (part 1), then the city (part 2)
const TH = read("thettana.zyxm"), ZYX = read("cities/zyx.zyxm");

test("the test maps' journeys: valid, their stops found with their chapter notes", () => {
  for (const t of [TH, ZYX]) assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);
  const m = model(TH); const r = m.features.find((f) => f.id === "zoey_leaves")!;
  assert.equal(r.rank, 1, "a journey shows at every zoom");
  assert.deepEqual(stopsOf(r, m).map((s) => [s.name, s.note]), [["Aurel", "Book 1 - Chapter 1"], ["Harrow", undefined], ["Zyx", "Zyx (city)"]]);
  const c = model(ZYX); const cr = c.features.find((f) => f.id === "zoey_arrives")!;
  assert.deepEqual(stopsOf(cr, c).map((s) => [s.name, s.note]), [["arrival", "Book 1 - Chapter 2"], ["The Gilded Eel", "The Gilded Eel"]]);
});

test("a new route is written into the journeys layer", () => {
  const t = addToLayer(TH, "journeys", routeStatement("zoey_2", "Zoey", [{ name: "zyx", x: 1211.5, y: 622.1 }, { name: "harrow", x: 1216.4, y: 858.3 }]));
  assert.match(t, /\n {2}zoey_2 is route\(who="Zoey", stops="zyx, harrow"\):\n {4}1211\.5,622\.1 1216\.4,858\.3\n/);
  assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);
});

test("a stop that is not a place on the map is reported, with a suggestion", () => {
  const bad = check(TH.replace('stops="aurel, harrow, zyx"', 'stops="aurel, harow, zyx"')).problems.filter((p) => p.code === "ZYXM037");
  assert.equal(bad.length, 1); assert.match(bad[0].message, /`harow` is not a place on this map\. Did you mean `harrow`\?/);
});

test("a character's journey across maps, in order: by part, else from the world down", () => {
  const maps = [{ path: "cities/zyx.zyxm", model: model(ZYX) }, { path: "thettana.zyxm", model: model(TH) }];
  assert.deepEqual(journeys(maps).get("Zoey")!.map((p) => p.mapName), ["Thettana", "Zyx"], "part=1, then part=2");
  const swapped = [{ path: "cities/zyx.zyxm", model: model(ZYX.replace("part=2", "part=1")) }, { path: "thettana.zyxm", model: model(TH.replace("part=1", "part=2")) }];
  assert.deepEqual(journeys(swapped).get("Zoey")!.map((p) => p.mapName), ["Zyx", "Thettana"], "part= decides");
  const none = [{ path: "cities/zyx.zyxm", model: model(ZYX.replace(", part=2", "")) }, { path: "thettana.zyxm", model: model(TH.replace(", part=1", "")) }];
  assert.deepEqual(journeys(none).get("Zoey")!.map((p) => p.mapName), ["Thettana", "Zyx"], "without part=: the world, then the city");
});

test("the SVG export numbers the stops", () => {
  const svg = renderSvg(model(ZYX), { allRanks: true });
  assert.match(svg, /<g id="journey-stops">[\s\S]*>1<\/text>[\s\S]*>2<\/text>/);
});
