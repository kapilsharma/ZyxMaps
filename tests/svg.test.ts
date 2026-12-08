import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";

const DIR = path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana");
const SNAP = path.resolve(import.meta.dirname, "snapshots");

// Snapshot tests (PRD: renders are checked against saved SVG). Set UPDATE_SNAPSHOTS=1 to rewrite them.
for (const f of ["thettana.zyxm", "cities/zyx.zyxm"]) {
  test(`svg snapshot: ${f}`, () => {
    const svg = renderSvg(buildModel(parse(fs.readFileSync(path.join(DIR, f), "utf8")).doc), { allRanks: true });
    const snap = path.join(SNAP, f.replace(/\//g, "_") + ".svg");
    if (process.env.UPDATE_SNAPSHOTS || !fs.existsSync(snap)) { fs.mkdirSync(SNAP, { recursive: true }); fs.writeFileSync(snap, svg); }
    assert.equal(svg, fs.readFileSync(snap, "utf8").replace(/\r\n/g, "\n"));
  });
}

test("svg: water is painted over land, labels are escaped", () => {
  const t = "---\nzyxm: 0.1\nname: A & B\nlevel: world\nseed: 1\nsize: 100 x 50\n---\nl is layer():\n  land is landmass(name=\"<Land>\", points=\"0,0 90,0 90,40 0,40\")\n  lake is sea(kind=lake, points=\"10,10 20,10 20,20\")\n";
  const svg = renderSvg(buildModel(parse(t).doc));
  assert.ok(svg.indexOf('id="landmass"') < svg.indexOf('id="sea"'));
  assert.match(svg, /&lt;Land&gt;/); assert.match(svg, /<title>A &amp; B<\/title>/);
});

test("an area of a map: its viewBox, only what is near it, and the ranks shown at that zoom", () => {
  const m = buildModel(parse(fs.readFileSync(path.join(DIR, "thettana.zyxm"), "utf8")).doc);
  const whole = renderSvg(m), area = renderSvg(m, { area: [1100, 800, 200, 125], pxWidth: 1600 });
  assert.match(area, /viewBox="1100 800 200 125" width="1600" height="1000"/);
  assert.ok(area.length < whole.length / 2, "features far from the area are left out");
  assert.match(area, /data-id="harrow"/); assert.doesNotMatch(area, /data-id="osk_port"/);
  // 20x the whole map: rank 3 and 4 names show (rankZoom 3 and 6), as they would in the editor
  assert.ok(/>Harrow</.test(area) && !/>Harrow</.test(whole));
});
