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
const TH = read("thettana.zyxm"), ZYX = read("cities/zyx.zyxm");
// Zoey: from Aurel down the coast road to Harrow, then by barge to Zyx (Thettana); in the city, from the quay to the inn
const th = addToLayer(TH, "journeys", routeStatement("zoey_1", "Zoey", [{ name: "aurel", x: 1205.8, y: 335.8 }, { name: "harrow", x: 1216.4, y: 858.3 }, { name: "zyx", x: 1211.5, y: 622.1 }]));
const zyx = addToLayer(ZYX, "journeys", routeStatement("zoey_2", "Zoey", [{ name: "arrival", x: 560, y: 180 }, { name: "inn", x: 1050, y: 330 }]));

test("a route through places: written, valid, its stops found with their notes", () => {
  assert.match(th, /\njourneys is layer\(\):\n {2}zoey_1 is route\(who="Zoey", stops="aurel, harrow, zyx"\):\n {4}1205\.8,335\.8 1216\.4,858\.3 1211\.5,622\.1\n/);
  assert.deepEqual(check(th).problems.filter((p) => p.severity === "error"), []);
  const m = model(zyx); const r = m.features.find((f) => f.id === "zoey_2")!;
  assert.equal(r.rank, 1, "a journey shows at every zoom");
  assert.deepEqual(stopsOf(r, m).map((s) => [s.name, s.note]), [["arrival", "Book 1 - Chapter 2"], ["The Gilded Eel", "The Gilded Eel"]]);
});

test("a stop that is not a place on the map is reported, with a suggestion", () => {
  const bad = check(th.replace('stops="aurel, harrow, zyx"', 'stops="aurel, harow, zyx"')).problems.filter((p) => p.code === "ZYXM037");
  assert.equal(bad.length, 1); assert.match(bad[0].message, /`harow` is not a place on this map\. Did you mean `harrow`\?/);
});

test("a character's journey across maps, in order: by part, else from the world down", () => {
  const maps = [{ path: "cities/zyx.zyxm", model: model(zyx) }, { path: "thettana.zyxm", model: model(th) }];
  const z = journeys(maps).get("Zoey")!;
  assert.deepEqual(z.map((p) => p.mapName), ["Thettana", "Zyx"], "the world, then the city");
  const withParts = [{ path: "cities/zyx.zyxm", model: model(zyx.replace('who="Zoey"', 'who="Zoey", part=1')) }, { path: "thettana.zyxm", model: model(th.replace('who="Zoey"', 'who="Zoey", part=2')) }];
  assert.deepEqual(journeys(withParts).get("Zoey")!.map((p) => p.mapName), ["Zyx", "Thettana"], "part= decides");
});

test("the SVG export numbers the stops", () => {
  const svg = renderSvg(model(zyx), { allRanks: true });
  assert.match(svg, /<g id="journey-stops">[\s\S]*>1<\/text>[\s\S]*>2<\/text>/);
});
