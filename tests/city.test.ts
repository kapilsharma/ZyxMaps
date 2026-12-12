import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { withGenerated, generatesAt, GENERATOR_VERSION } from "../src/engine/generate/pipeline.ts";
import { generateCity } from "../src/engine/generate/city.ts";
import { serializeResult, deserializeResult } from "../src/engine/generate/result.ts";
import { pointInPolygon, labelAnchor } from "../src/engine/geometry/polygon.ts";
import { hashString } from "../src/engine/generate/random.ts";

const TM = path.resolve(import.meta.dirname, "fixtures/TestMaps");
const zyxText = fs.readFileSync(path.join(TM, "Handmade/cities/zyx.zyxm"), "utf8");
const zyx = () => buildModel(parse(zyxText).doc);
const land = (m: ReturnType<typeof zyx>) => m.features.find((f) => f.id === "inherited.aurelan")!.points;
// the Silverrun in Zyx runs from (402,0) to (992,640) to the mouth at (1300,804): y on it at x
const riverY = (x: number) => (x <= 992 ? (x - 402) * 640 / 590 : 640 + (x - 992) * 164 / 308);

test("city: generated for city maps; the same file always gives the same city", () => {
  assert.ok(generatesAt("city") && generatesAt("world") && !generatesAt("district"));
  const a = generateCity(zyx()), b = generateCity(zyx());
  const d = (r: typeof a) => hashString(JSON.stringify([r.features, [...r.filled], [...r.names]]));
  assert.equal(d(a), d(b));
  assert.equal(a.version, GENERATOR_VERSION);
});

test("city: districts, a wall and streets for Zoey Nyxx's city, as the file asks", () => {
  const r = generateCity(zyx());
  const districts = r.features.filter((f) => f.type === "district");
  const inner = districts.filter((f) => !["slums", "farmland"].includes(f.attrs.kind));
  assert.ok(inner.length >= 5 && inner.length <= 8, `generate district(count=5), plus wards for cells cut off by the river or the Old Town: ${inner.length}`);
  const streets = r.features.filter((f) => f.type === "road" && f.attrs.kind === "street");
  assert.ok(streets.length > 20 && streets.length <= 80, `streets: ${streets.length}`);
  assert.ok(r.features.some((f) => f.type === "road" && f.attrs.kind === "road"), "main roads");
  // the wall is the author's (wall is wall(gates=4)): filled in, not a second one
  assert.ok(r.filled.get("wall")?.kind === "line" && r.filled.get("wall")!.points.length >= 16);
  assert.ok(!r.features.some((f) => f.type === "wall"));
  // ... and goes round the Old Town
  const ot = buildModel(parse(zyxText).doc).features.find((f) => f.id === "old_town")!;
  const [ox, oy] = labelAnchor(ot.points); const wp = r.filled.get("wall")!.points;
  assert.ok(pointInPolygon(ox, oy, wp), "the Old Town is inside the wall");
});

test("city: the author's districts are kept; named ones are placed by their hint", () => {
  const m = zyx(); const r = generateCity(m);
  assert.ok(!r.filled.has("old_town"), "a drawn district keeps its own outline");
  const docks = r.filled.get("docks"), market = r.filled.get("market");
  assert.ok(docks && market, "docks and market are placed");
  const [dx, dy] = labelAnchor(docks!.points);
  assert.ok(dy > riverY(dx), "the docks are on the south bank");
  assert.ok(Math.hypot(dx - 1300, dy - 804) < 700, "near the river mouth");
  const shown = withGenerated(m, r);
  assert.equal(shown.features.find((f) => f.id === "market")!.label, "Saltmarket", "the override names the market");
  assert.ok(shown.features.find((f) => f.id === "docks")!.label === "The Docks");
  // generated districts stay out of the Old Town
  const ot = m.features.find((f) => f.id === "old_town")!;
  for (const f of r.features.filter((x) => x.type === "district")) { const [x, y] = labelAnchor(f.points); assert.ok(!pointInPolygon(x, y, ot.points), `${f.id} inside the Old Town`); }
});

test("city: nothing in the sea, streets not in the river", () => {
  const m = zyx(); const r = generateCity(m); const L = land(m);
  for (const f of r.features.filter((x) => x.type === "road" && x.attrs.kind === "street"))
    for (let i = 0; i < f.points.length; i += 2) assert.ok(pointInPolygon(f.points[i], f.points[i + 1], L), `${f.id} point in the sea`);
  for (const f of r.features.filter((x) => x.type === "district")) { const [x, y] = labelAnchor(f.points); assert.ok(pointInPolygon(x, y, L), `${f.id} in the sea`); }
  const wp = r.filled.get("wall")!.points;
  for (let i = 0; i < wp.length; i += 2) assert.ok(pointInPolygon(wp[i], wp[i + 1], L), "wall in the sea");
});

test("city: districts get names by kind; the result goes through the cache", () => {
  const r = generateCity(zyx());
  const names = [...r.names.values()].map((n) => n.name);
  assert.ok(names.some((n) => / (Ward|Row|Close|Market|Hill|End|Fields|Docks)$/.test(n)), names.join(", "));
  assert.equal(new Set(names).size, names.length, "no name twice");
  const back = deserializeResult(serializeResult(r), GENERATOR_VERSION)!;
  assert.deepEqual(back.features, r.features);
  assert.deepEqual([...back.filled], [...r.filled]);
});

test("worker: a city map runs the city generator", async () => {
  const { runGeneration } = await import("../src/worker/run.ts");
  const msgs: { type: string; result?: { features: { type: string }[] } }[] = [];
  runGeneration({ id: 1, model: zyx() }, (m) => msgs.push(m as never));
  const done = msgs.find((m) => m.type === "done")!;
  assert.ok(done.result!.features.some((f) => f.type === "district"));
});

test("city: east and west bank hints put a district on that side of the river", () => {
  // the Silverrun crosses Zyx from (402,0) to (992,640) to (1300,804): x on it at y
  const riverX = (y: number) => (y <= 640 ? 402 + (y * 590) / 640 : 992 + ((y - 640) * 308) / 164);
  for (const side of ["west", "east"]) {
    const m = buildModel(parse(zyxText.replace('hint="between the two bridges"', `hint="${side} bank"`)).doc);
    const [x, y] = labelAnchor(generateCity(m).filled.get("market")!.points);
    assert.ok(side === "west" ? x < riverX(y) : x > riverX(y), `${side} bank: market at ${Math.round(x)},${Math.round(y)}, river at x=${Math.round(riverX(y))}`);
  }
});

test("city: an area whose clipping trips polygon-clipping still generates (it used to throw)", () => {
  // a city made from a generated world, where one cell edge nearly touches the coast
  const t = fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/city-clip-edge.zyxm"), "utf8");
  const r = generateCity(buildModel(parse(t).doc));
  assert.ok(r.features.some((f) => f.type === "district"));
});
