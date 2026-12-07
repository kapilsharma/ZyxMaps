// Sub-maps (M4, ADR 0001): a child made from an area of its parent.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addSubmapLine, childLevel, childScaleText, inheritedStatements, newSubmapText, scaleFor, slug, type Area } from "../src/engine/submap.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { pointInPolygon } from "../src/engine/geometry/polygon.ts";

const THETTANA = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
const model = (t: string) => buildModel(parse(t).doc);
const errors = (t: string) => check(t).problems.filter((p) => p.severity === "error");
const ZYX: Area = [1179, 602, 64, 40];

test("scale, level and units for a child", () => {
  assert.equal(scaleFor(ZYX), 40);
  assert.ok([5, 8].includes(scaleFor([0, 0, 400, 200])));
  assert.equal(childLevel("world", 64, 4096), "city");
  assert.equal(childLevel("world", 600, 4096), "region");
  assert.equal(childLevel("region", 100, 2560), "city");
  assert.equal(childLevel("city", 100, 2560), "district");
  assert.equal(childScaleText("1 unit = 10 km", 40), "1 unit = 250 m");
  assert.equal(childScaleText("1 unit = 10 km", 4), "1 unit = 2.5 km");
  assert.equal(childScaleText("1 unit = 0.25 km", 40), "1 unit = 6.25 m");
  assert.equal(slug("Zoey's Harbour"), "zoeys-harbour");
});

test("a child of Thettana at Zyx: valid, Aurelan's coast and the Silverrun clipped and scaled by 40", () => {
  const t = newSubmapText(model(THETTANA), ZYX, { name: "Zyx", level: "city", parentLink: "thettana", childLink: "cities/zyx", seed: 7731 });
  assert.deepEqual(errors(t), []);
  assert.match(t, /\nsize: 2560 x 1600 {2}# map units\nscale: 1 unit = 250 m\nparent: \[\[thettana\]\]\narea: "1179 602 64 40"\n/);
  assert.match(t, /\ninherited\(from=\[\[thettana\]\], area="1179 602 64 40", scale=40, parent-hash="[0-9a-f]{16}"\):\n/);
  const m = model(t);
  const coast = m.features.find((f) => f.id === "inherited.aurelan")!; const river = m.features.find((f) => f.id === "inherited.silverrun")!;
  assert.equal(coast.section, "inherited"); assert.equal(coast.label, "Aurelan"); assert.equal(river.label, "Silverrun");
  for (const f of m.features) for (let i = 0; i < f.points.length; i += 2) assert.ok(f.points[i] >= -0.05 && f.points[i] <= 2560.05 && f.points[i + 1] >= -0.05 && f.points[i + 1] <= 1600.05, `${f.id} stays in the child`);
  // the same place on both maps: a parent point inside Aurelan is inside the child's coast at (p - area) * 40
  const parentCoast = model(THETTANA).features.find((f) => f.id === "aurelan")!;
  for (const [x, y] of [[1190, 610], [1200, 630], [1235, 615]]) assert.equal(pointInPolygon((x - 1179) * 40, (y - 602) * 40, coast.points), pointInPolygon(x, y, parentCoast.points), `${x},${y}`);
});

test("the hash changes only when the parent changes inside the area", () => {
  const h = (t: string) => /parent-hash="([0-9a-f]+)"/.exec(newSubmapText(model(t), ZYX, { name: "Zyx", level: "city", parentLink: "thettana", childLink: "cities/zyx", seed: 1 }))![1];
  const base = h(THETTANA);
  assert.equal(h(THETTANA.replace('label("Sea of Storms", x=3300', 'label("Sea of Storms", x=3310')), base, "an edit elsewhere");
  assert.notEqual(h(THETTANA.replace("1211.9,611.9", "1213.9,611.9")), base, "a coast point inside the area moved");
});

test("open sea gives an empty inherited section; generated rivers come with their generated names", async () => {
  assert.deepEqual(inheritedStatements(model(THETTANA), [3600, 300, 50, 30], 50), []);
  const t = newSubmapText(model(THETTANA), [3600, 300, 50, 30], { name: "Open Sea", level: "city", parentLink: "thettana", childLink: "cities/open-sea", seed: 1 });
  assert.deepEqual(errors(t), []);
  const { generate, withGenerated } = await import("../src/engine/generate/pipeline.ts");
  const m = model(THETTANA); const shown = withGenerated(m, generate(m));
  const r = shown.features.find((f) => f.section === "generated" && f.type === "river" && f.label)!;
  const i = Math.floor(r.points.length / 4) * 2; const area: Area = [r.points[i] - 30, r.points[i + 1] - 20, 60, 40];
  const st = inheritedStatements(shown, area, scaleFor(area)).join("\n");
  assert.ok(st.includes(`${r.id.replace("generated.", "").replace(".", "_")} is river(name="${r.label}"`), st.slice(0, 300));
});

test("the parent gets one submap line, next to the others", () => {
  const t = addSubmapLine(THETTANA, "cities/harrow", [1640, 650, 40, 25], "city");
  assert.match(t, /\nsubmap\(map=\[\[cities\/zyx\]\], area="1179 602 64 40", level=city\)\nsubmap\(map=\[\[cities\/harrow\]\], area="1640 650 40 25", level=city\)\n/);
  assert.equal(t.split("\n").length, THETTANA.split("\n").length + 1);
});
