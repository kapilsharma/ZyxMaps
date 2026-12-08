import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { check } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { renderSvg } from "../src/engine/export/svg.ts";
import { ATLAS, PARCHMENT, STYLE_NAMES, cellColor, styleNamed } from "../src/engine/style.ts";

const TM = path.resolve(import.meta.dirname, "fixtures/TestMaps");
const thettana = fs.readFileSync(path.join(TM, "Thettana/thettana.zyxm"), "utf8");
const withStyle = (text: string, style: string) => text.replace(/^seed:/m, `style: ${style}\nseed:`);

test("styles: atlas and parchment are built in; a map names one with style:", () => {
  assert.deepEqual(STYLE_NAMES, ["atlas", "parchment"]);
  assert.equal(styleNamed("parchment"), PARCHMENT); assert.equal(styleNamed(" Parchment "), PARCHMENT);
  assert.equal(styleNamed(undefined), ATLAS); assert.equal(styleNamed("neon"), ATLAS);
  assert.equal(buildModel(parse(withStyle(thettana, "parchment")).doc).style, "parchment");
  assert.equal(buildModel(parse(thettana).doc).style, undefined);
});

test("styles: an unknown style is a warning that names the built-in ones", () => {
  const p = check(withStyle(thettana, "parchmnet")).problems.filter((x) => x.code === "ZYXM038");
  assert.equal(p.length, 1); assert.equal(p[0].severity, "warning");
  assert.match(p[0].message, /Did you mean `parchment`/);
  assert.equal(check(withStyle(thettana, "parchment")).problems.filter((x) => x.code === "ZYXM038").length, 0);
});

test("styles: parchment shades the land by height in sepia, atlas by biome", () => {
  const low = cellColor(PARCHMENT, 7, 25), high = cellColor(PARCHMENT, 7, 80);
  assert.equal(cellColor(PARCHMENT, 3, 50), cellColor(PARCHMENT, 9, 50), "the biome does not matter in sepia");
  const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
  assert.ok(lum(high) < lum(low), "darker uphill");
  assert.notEqual(cellColor(ATLAS, 3, 50), cellColor(ATLAS, 9, 50));
});

test("styles: a parchment SVG has its paper, ripples, inks and font; atlas has none of them", () => {
  const p = renderSvg(buildModel(parse(withStyle(thettana, "parchment")).doc));
  assert.match(p, /<g id="ripples"/); assert.match(p, /<rect id="paper"/); assert.match(p, /feTurbulence/);
  assert.ok(p.includes(`fill="${PARCHMENT.sea}"`) && p.includes("Palatino"));
  const a = renderSvg(buildModel(parse(thettana).doc));
  assert.doesNotMatch(a, /ripples|paper-grain|Palatino/);
  // the export's own choice wins over the map's
  assert.match(renderSvg(buildModel(parse(thettana).doc), { style: PARCHMENT }), /<g id="ripples"/);
});
