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

const THETTANA = fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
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

test("refreshing Zoey Nyxx's city: only the inherited section changes, and then it is up to date", async () => {
  const { refreshInherited, inheritedUpToDate, inheritedInfo } = await import("../src/engine/submap.ts");
  const ZYXT = fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana/cities/zyx.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const parent = model(THETTANA);
  assert.deepEqual(inheritedInfo(ZYXT)?.area, [1179, 602, 64, 40]);
  assert.equal(inheritedUpToDate(ZYXT, parent, 2560), true, "the test map was brought in step in slice 4.5");
  const M1 = ZYXT.replace(/, parent-hash="[0-9a-f]+"/, ""); // as the M1 file was: no parent-hash
  assert.equal(inheritedUpToDate(M1, parent, 2560), false, "no parent-hash: out of date");
  const r = refreshInherited(M1, parent, 2560)!;
  assert.ok(r.changed);
  assert.deepEqual(errors(r.text), []);
  assert.equal(inheritedUpToDate(r.text, parent, 2560), true);
  // everything outside the section is as it was
  const outside = (t: string) => { const ls = t.split("\n"); const a = ls.findIndex((l) => l.startsWith("inherited(")); let b = a + 1; while (b < ls.length && ls[b].startsWith("  ")) b++; return [...ls.slice(0, a), ...ls.slice(b)].join("\n"); };
  assert.equal(outside(r.text), outside(M1));
  assert.equal(refreshInherited(r.text, parent, 2560)!.changed, false, "a second refresh changes nothing");
  // the parent changes inside the area: out of date again
  assert.equal(inheritedUpToDate(r.text, model(THETTANA.replace("1211.9,611.9", "1213.9,611.9")), 2560), false);
});

test("a region map keeps the land its parent gives it: no template land of its own", async () => {
  const { generate } = await import("../src/engine/generate/pipeline.ts");
  const area: Area = [900, 60, 900, 520]; // most of Aurelan and some of the Inner Sea
  const t = newSubmapText(model(THETTANA), area, { name: "North Aurelan", level: "region", parentLink: "thettana", childLink: "regions/north-aurelan", seed: 99 });
  const m = model(t); const g = generate(m);
  const inherited = m.features.filter((f) => f.type === "landmass" && f.section === "inherited");
  assert.ok(inherited.length >= 1);
  assert.equal(g.features.filter((f) => f.type === "landmass").length, 0, "no generated land: it all comes from Thettana");
  assert.ok(g.features.some((f) => f.type === "river"), "rivers are generated on the inherited land");
});

test("outlines that differ only by rounding are the same; a moved point is not", async () => {
  const { sameOutlines } = await import("../src/engine/submap.ts");
  const a = ["  aurelan is landmass(name=\"Aurelan\"):", "    0,0 100,77.8 200,0 200,0.1"];
  assert.ok(sameOutlines(a, ["  aurelan is landmass(name=\"Aurelan\"):", "    0,0 100,77.7 200,0"]));
  assert.ok(!sameOutlines(a, ["  aurelan is landmass(name=\"Aurelan\"):", "    0,0 100,79 200,0"]));
  assert.ok(!sameOutlines(a, ["  aurelan_2 is landmass(name=\"Aurelan\"):", "    0,0 100,77.8 200,0"]));
});

test("a child written by hand, without inherited(...): check warns, and a refresh adds the section", async () => {
  const { refreshInherited, inheritedUpToDate, inheritedInfo } = await import("../src/engine/submap.ts");
  const { check } = await import("../src/engine/format/validator.ts");
  const ZYXT = fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana/cities/zyx.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const ls = ZYXT.split("\n"); const a = ls.findIndex((l) => l.startsWith("inherited(")); let b = a + 1; while (ls[b].startsWith("  ")) b++;
  const bare = [...ls.slice(0, a - 1), ...ls.slice(b)].join("\n"); // without the section and its comment
  assert.ok(!bare.includes("inherited("));
  assert.deepEqual(check(bare).problems.filter((p) => p.code === "ZYXM036").map((p) => p.severity), ["warning"]);
  assert.equal(inheritedInfo(bare)?.missing, true);
  const parent = model(THETTANA);
  assert.equal(inheritedUpToDate(bare, parent, 2560), false);
  const r = refreshInherited(bare, parent, 2560)!;
  assert.ok(r.changed); assert.deepEqual(errors(r.text), []);
  assert.equal(inheritedUpToDate(r.text, parent, 2560), true);
  // the same outlines as the committed map, after its intent and before its own layers
  const section = (t: string) => { const l = t.split("\n"); const i = l.findIndex((x) => x.startsWith("inherited(")); let j = i + 1; while (l[j]?.startsWith("  ")) j++; return l.slice(i + 1, j).join("\n"); };
  assert.equal(section(r.text), section(ZYXT));
  const lines = r.text.split("\n");
  assert.ok(lines.findIndex((l) => l.startsWith("inherited(")) > lines.findIndex((l) => l.startsWith("intent:")));
  assert.ok(lines.findIndex((l) => l.startsWith("inherited(")) < lines.findIndex((l) => l.startsWith("districts is layer")));
  assert.equal(check(r.text).problems.filter((p) => p.code === "ZYXM036").length, 0);
});

test("a sub-map of an area with fractions (as a drag gives) is in step the moment it is made", async () => {
  const { newSubmapText, inheritedUpToDate } = await import("../src/engine/submap.ts");
  const parent = model(THETTANA);
  const t = newSubmapText(parent, [1180.4321, 603.987, 47.77, 29.81], { name: "Frac", level: "city", parentLink: "thettana", childLink: "cities/frac", seed: 1 });
  assert.match(t, /area: "1180.4 604 47.8 29.8"/);
  assert.equal(inheritedUpToDate(t, parent, model(t).width), true);
});
