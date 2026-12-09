// Drawing a generated world (issue #9): colours, state names along curves, map-scale rivers, relief icons, dashed
// routes and marker symbols, in the generated features and in the SVG export.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { renderSvg } from "../src/engine/export/svg.ts";
import { realmLabelPath, realmLabelSize } from "../src/engine/geometry/labelpath.ts";
import { MARKER_SYMBOL, markerSymbol, realmLook } from "../src/engine/style.ts";
import { MARKER_ICONS, MARKER_KINDS } from "../src/engine/format/validator.ts";
import { generateWorld } from "../src/engine/generate/world/index.ts";
import { getColors, getMixedColor, stateColors } from "../src/engine/generate/world/colors.ts";

const map = (seed = 3) => buildModel(check(`---\nzyxm: 0.1\nname: W\nlevel: world\nseed: ${seed}\nsize: 4096 x 2048\n---\n\n`).doc);
const HEX = /^#[0-9a-f]{6}$/;

test("colours: every state, province, culture and religion has one; neighbouring states differ", () => {
  const g = generate(map());
  for (const type of ["state", "province", "culture", "religion"]) for (const f of g.features.filter((x) => x.type === type)) assert.match(f.attrs.color, HEX, `${f.id}`);
  const { world: w } = generateWorld(4096, 2048, 10000, 3);
  for (const s of w.pack.states.filter((s) => s.i)) for (const n of s.neighbors ?? []) if (n) assert.notEqual(s.color, w.pack.states[n].color, `${s.name} and ${w.pack.states[n].name}`);
  let k = 0; const rnd = () => ((k = (k * 9301 + 49297) % 233280) / 233280);
  assert.equal(new Set(getColors(rnd, 20)).size, 20, "distinct culture colours");
  assert.match(getMixedColor(rnd, "#66c2a5"), HEX);
  assert.equal(stateColors(rnd, [{ i: 0 }, { i: 1, neighbors: [2] }, { i: 2, neighbors: [1] }]).length, 3);
});

test("a state's name follows a curve inside it, never steeper than 25°, sized to fit", () => {
  const square = [0, 0, 1000, 0, 1000, 400, 0, 400];
  const lp = realmLabelPath(square)!;
  assert.ok(lp.length > 600 && lp.length < 1000, `length ${lp.length}`);
  assert.ok(lp.path[0] < lp.path[lp.path.length - 2], "left to right");
  for (let i = 0; i < lp.path.length; i += 2) assert.ok(lp.path[i] > 0 && lp.path[i] < 1000 && lp.path[i + 1] > 0 && lp.path[i + 1] < 400, "inside the area");
  const steep = realmLabelPath([0, 0, 100, 0, 1100, 1000, 1000, 1000])!; // a diagonal band
  const dx = steep.path.at(-2)! - steep.path[0], dy = steep.path.at(-1)! - steep.path[1];
  assert.ok(Math.abs(Math.atan2(dy, dx)) <= (26 * Math.PI) / 180, "tilted no more than 25°");
  assert.ok(realmLabelSize("Preia", 600, 4096) <= 4096 * 0.022 && realmLabelSize("A very long state name indeed", 100, 4096) >= 4096 * 0.004);
});

test("rivers widen downstream in map units; relief icons stand on high land", () => {
  const g = generate(map(7));
  const rivers = g.features.filter((f) => f.type === "river");
  assert.ok(rivers.length && rivers.every((r) => r.mapWidths && r.widths!.length === r.points.length / 2));
  for (const r of rivers) assert.ok(r.widths!.at(-1)! >= r.widths![0] - 1e-9, `${r.id} is no narrower at its mouth`);
  const stamps = g.features.filter((f) => f.type === "stamp");
  assert.ok(stamps.length && stamps.every((s) => ["mountain", "snowy-mountain", "hill"].includes(s.attrs.symbol) && Number(s.attrs.size) > 0), "mountain and hill stamps");
  const icons = stamps.reduce((a, s) => a + s.points.length / 2, 0);
  assert.ok(icons > 100 && icons < 10000, `${icons} relief icons`);
});

test("the export draws states clipped to the land with their colours and curved names, dashed trails and marker symbols", () => {
  const m = map(); const svg = renderSvg(withGenerated(m, generate(m)));
  assert.match(svg, /<clipPath id="realm-land">/);
  assert.match(svg, /<g id="state" clip-path="url\(#realm-land\)"/);
  const state = withGenerated(m, generate(m)).features.find((f) => f.type === "state")!;
  assert.ok(svg.includes(`fill="${realmLook(state).fill}"`), "a state in its own colour");
  assert.match(svg, /letter-spacing="0.12em"[^>]*><textPath/, "a state's name along a curve");
  assert.match(svg, /stroke-dasharray/, "dashed trails and sea routes");
  for (const k of [...MARKER_KINDS, ...MARKER_ICONS]) assert.ok(MARKER_SYMBOL[k], `a symbol for ${k}`);
  assert.equal(markerSymbol({ kind: "inn", icon: "camp" }), MARKER_SYMBOL.inn, "the kind wins over the icon");
  assert.equal(markerSymbol({}), MARKER_SYMBOL.pin);
});
