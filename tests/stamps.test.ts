// Stamps and scatter (slice 3.4): the stamp feature, placing, scattering, erasing, export.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addStamps, eraseStamps, moveVertex, removeVertex } from "../src/engine/format/featureEdit.ts";
import { scatterPoints, pointsOutside, stampJitter, SYMBOLS } from "../src/engine/stamps.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { hitTest } from "../src/engine/geometry/hit.ts";
import { renderSvg } from "../src/engine/export/svg.ts";

const THETTANA = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
const errors = (t: string) => check(t).problems.filter((p) => p.severity === "error");

test("a stamp is a group of one symbol at many points; unknown built-in symbols are reported", () => {
  const t = THETTANA + "\nstamps is layer():\n  peaks is stamp(symbol=mountain, size=24):\n    1200,400 1230,410\n  dunes is stamp(set=desert, symbol=dune):\n    3000,1000\n";
  assert.deepEqual(errors(t), []);
  const f = model(t).features.find((x) => x.id === "peaks")!;
  assert.equal(f.kind, "points"); assert.deepEqual(f.points, [1200, 400, 1230, 410]);
  const bad = errors(t.replace("symbol=mountain", "symbol=mountian"));
  assert.equal(bad[0]?.code, "ZYXM035"); assert.match(bad[0].message, /Did you mean `mountain`/);
  assert.equal(errors(t.replace("symbol=mountain, ", ""))[0]?.code, "ZYXM023");
});

test("placing: a new group, then nearby symbols of the same kind join it; far ones start another", () => {
  let r = addStamps(THETTANA, model(THETTANA).features, "mountain", undefined, 24, [1200, 400]) as { text: string; id: string };
  assert.equal(r.id, "stamp_1"); assert.match(r.text, /\nstamps is layer\(\):\n  stamp_1 is stamp\(symbol=mountain, size=24\):\n    1200,400\n/);
  r = addStamps(r.text, model(r.text).features, "mountain", undefined, 24, [1250, 410, 1290, 405]) as { text: string; id: string };
  assert.equal(r.id, "stamp_1"); assert.match(r.text, /stamp_1 is stamp\(symbol=mountain, size=24\):\n    1200,400 1250,410 1290,405\n/);
  r = addStamps(r.text, model(r.text).features, "mountain", undefined, 24, [3000, 1500]) as { text: string; id: string };
  assert.equal(r.id, "stamp_2");
  r = addStamps(r.text, model(r.text).features, "pine", undefined, 24, [1210, 420]) as { text: string; id: string };
  assert.equal(r.id, "stamp_3", "another symbol is another group");
  const c = addStamps(r.text, model(r.text).features, "dune", "my desert", 10, [500, 500]) as { text: string };
  assert.match(c.text, /stamp_4 is stamp\(set="my desert", symbol=dune, size=10\):/);
  assert.deepEqual(errors(c.text), []);
});

test("scatter: spread over the brush, spaced apart, never on top of existing symbols, the same every time", () => {
  const a = scatterPoints([1000, 1000, 1200, 1000], 40, 15);
  assert.deepEqual(a, scatterPoints([1000, 1000, 1200, 1000], 40, 15));
  assert.ok(a.length / 2 > 20, `${a.length / 2} points`);
  for (let i = 0; i < a.length; i += 2) {
    assert.ok(a[i] >= 950 && a[i] <= 1250 && Math.abs(a[i + 1] - 1000) <= 41);
    for (let k = i + 2; k < a.length; k += 2) assert.ok(Math.hypot(a[i] - a[k], a[i + 1] - a[k + 1]) >= 14.9);
  }
  const b = scatterPoints([1000, 1000, 1200, 1000], 40, 15, a);
  assert.ok(b.length < a.length / 4, "an area already full takes few more");
});

test("erasing removes the symbols under the brush; an emptied group is deleted", () => {
  const t = THETTANA + "\nstamps is layer():\n  peaks is stamp(symbol=mountain, size=24):\n    1200,400 1230,410 1500,700\n";
  assert.deepEqual(pointsOutside([1200, 400, 1230, 410, 1500, 700], [1210, 400, 1220, 405], 20), [1500, 700]);
  let r = eraseStamps(t, model(t).features, [1210, 400, 1220, 405], 20) as { text: string };
  assert.match(r.text, /peaks is stamp\(symbol=mountain, size=24\):\n    1500,700\n/);
  r = eraseStamps(r.text, model(r.text).features, [1500, 700], 10) as { text: string };
  assert.doesNotMatch(r.text, /peaks is/);
  assert.ok("refused" in eraseStamps(t, model(t).features, [10, 10], 5));
});

test("a symbol is hit on its body; one symbol can be moved or removed", () => {
  const t = THETTANA + "\nstamps is layer():\n  peaks is stamp(symbol=mountain, size=24):\n    1200,400 1230,410\n";
  const fs2 = model(t).features;
  assert.equal(hitTest(fs2, 1200, 390, 2)?.id, "peaks", "above the foot, on the mountain");
  assert.notEqual(hitTest(fs2, 1200, 440, 2)?.id, "peaks", "below it");
  const f = fs2.find((x) => x.id === "peaks")!;
  assert.match((moveVertex(t, f, 1, 1240, 420) as { text: string }).text, /    1200,400 1240,420\n/);
  assert.match((removeVertex(t, f, 0) as { text: string }).text, /peaks is stamp\(symbol=mountain, size=24\):\n    1230,410\n/);
});

test("export: each symbol is defined once and placed with <use>; custom stamps are embedded", () => {
  const t = THETTANA + "\nstamps is layer():\n  peaks is stamp(symbol=mountain, size=24):\n    1200,400 1230,410\n  dunes is stamp(set=desert, symbol=dune, size=10):\n    3000,1000\n";
  const svg = renderSvg(model(t), { stamps: { "desert/dune": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 5'><path d='M0 5 Q5 0 10 5'/></svg>" } });
  assert.equal(svg.match(/<symbol id="zyx-stamp-mountain"/g)?.length, 1);
  assert.equal(svg.match(/<use href="#zyx-stamp-mountain"/g)?.length, 2);
  assert.match(svg, /<symbol id="zyx-stamp-desert_dune"[^>]*><image [^>]*href="data:image\/svg\+xml/);
  const h = 24 * stampJitter(1200, 400); assert.ok(h >= 24 * 0.85 && h <= 24 * 1.15);
  assert.ok(Object.keys(SYMBOLS).length >= 8);
});

test("placing stamps does not regenerate the map, and generation does not name them", async () => {
  const { generationText, cacheKey } = await import("../src/engine/generate/result.ts");
  const r = addStamps(THETTANA, model(THETTANA).features, "mountain", undefined, 24, [1200, 400, 1230, 410]) as { text: string };
  assert.equal(cacheKey(generationText(r.text), "v"), cacheKey(generationText(THETTANA), "v"));
  const { generate } = await import("../src/engine/generate/pipeline.ts");
  const m = model(r.text); assert.equal(generate(m).names.has("stamp_1"), false);
});
