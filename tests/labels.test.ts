// Labels along curves, regions and borders (slice 3.5).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addLabel, addLine, paintFeatures, renameFeature } from "../src/engine/format/featureEdit.ts";
import { placeAlong } from "../src/engine/geometry/textpath.ts";
import { dashed } from "../src/engine/geometry/line.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";

const THETTANA = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
const errors = (t: string) => check(t).problems.filter((p) => p.severity === "error");

test("letters along a curve: centred, spaced by their widths, turned with the line, never upside down", () => {
  const at = placeAlong([0, 0, 100, 0], [10, 10, 10])!;
  assert.deepEqual(at.filter((_, i) => i % 3 === 0), [40, 50, 60]);
  assert.ok(at.filter((_, i) => i % 3 === 2).every((a) => a === 0));
  const back = placeAlong([100, 0, 0, 0], [10, 10, 10])!; // drawn right to left: read left to right anyway
  assert.deepEqual(back.filter((_, i) => i % 3 === 0), [40, 50, 60]);
  const up = placeAlong([0, 0, 0, -100], [10])!; assert.ok(Math.abs(up[2] + Math.PI / 2) < 1e-9);
  assert.equal(placeAlong([0, 0, 20, 0], [10, 10, 10]), null, "too short");
});

test("a label at a point, and a label along a curve, go into the labels layer; renaming works on both", () => {
  const a = addLabel(THETTANA, "The Shallows", [1400, 640]);
  assert.match(a.text, /\n  label\("The Shallows", x=1400, y=640\)\n/);
  const m = model(a.text); const f = m.features.find((x) => x.id === a.id)!;
  assert.equal(f.label, "The Shallows");
  const b = addLabel(a.text, "Silver Coast", [1000, 500, 1100, 480, 1200, 500]);
  assert.match(b.text, /\n  label\("Silver Coast"\):\n    1000,500 1100,480 1200,500\n/);
  assert.deepEqual(errors(b.text), []);
  const c = model(b.text).features.find((x) => x.id === b.id)!;
  assert.equal(c.kind, "line"); assert.equal(c.label, "Silver Coast");
  assert.match((renameFeature(b.text, c, "Gold Coast") as { text: string }).text, /label\("Gold Coast"\):\n    1000,500/);
  const fresh = addLabel(THETTANA.replace(/\nlabels is layer\(\):[\s\S]*?\n\n/, "\n"), "Lonely", [5, 5]);
  assert.equal(model(fresh.text).features.find((x) => x.id === fresh.id)?.label, "Lonely", "a new labels layer: the id still points at the label");
});

test("export: curved labels use textPath, and `along=` follows another feature's line", () => {
  const b = addLabel(THETTANA, "Silver Coast", [1200, 500, 1100, 480, 1000, 500]);
  const t = b.text + "\n";
  const svg = renderSvg(model(t + "extra is layer():\n  label(\"Kings' Way\", along=kings_road)\n"), { allRanks: true });
  assert.match(svg, /<path id="zyx-curve-0" d="M1000,500 L1100,480 L1200,500"/, "reversed to read left to right");
  assert.match(svg, /<textPath href="#zyx-curve-0" startOffset="50%">Silver Coast<\/textPath>/);
  assert.match(svg, /<textPath href="#zyx-curve-1" startOffset="50%">Kings' Way<\/textPath>/);
});

test("regions are painted on land only; borders are dashed lines in the political layer", () => {
  const m = model(THETTANA);
  // a stroke from Aurelan's coast out to sea: the region keeps to the land
  const aur = m.features.find((f) => f.id === "aurelan")!;
  const r = paintFeatures(THETTANA, m.features, "region", [aur.points[0] - 60, aur.points[1], aur.points[0] + 60, aur.points[1]], 50, [4096, 2048]) as { text: string };
  assert.match(r.text, /\npolitical is layer\(\):[\s\S]*\n  region_1 is region\(\):\n/);
  const reg = model(r.text).features.find((f) => f.id === "region_1")!;
  for (let i = 0; i < reg.points.length; i += 2) { // every corner on (or at the edge of) Aurelan
    const x = reg.points[i], y = reg.points[i + 1]; let near = pointInPolygon(x, y, aur.points);
    for (let k = 0; k < aur.points.length && !near; k += 2) near = Math.hypot(aur.points[k] - x, aur.points[k + 1] - y) < 25;
    assert.ok(near, `${x},${y} is off the land`);
  }
  assert.ok("refused" in paintFeatures(THETTANA, m.features, "region", [3600, 300], 30, [4096, 2048]));
  const b = addLine(r.text, "border", [1000, 300, 1100, 350], [["kind", "disputed"]]);
  assert.match(b.text, /border_1 is border\(kind=disputed\):/);
  assert.deepEqual(errors(b.text), []);
  const svg = renderSvg(model(b.text), { allRanks: true });
  assert.match(svg, /data-id="region_1"[^>]*fill-opacity="0.16"[^>]*stroke-dasharray/);
  assert.match(svg, /data-id="border_1"[^>]*stroke-dasharray/);
});

test("dashes along a line: on, off, on", () => {
  const d = dashed([0, 0, 100, 0], false, 10, 5);
  assert.equal(d.length, 7);
  assert.deepEqual(d[0], [0, 0, 10, 0]); assert.deepEqual(d[1], [15, 0, 25, 0]);
  assert.equal(dashed([0, 0, 10, 0, 10, 10, 0, 10], true, 4, 4).length, 5);
});
