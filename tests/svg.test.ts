import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";

const DIR = path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana");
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
