// Map edits are small text edits (ADR 0002, 0006): each one changes only the lines it must.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setAttr, setPoints, deleteFeature, addToLayer, upsertOverride, deleteGenerated, quoted } from "../src/engine/format/edit.ts";
import { check } from "../src/engine/format/validator.ts";
import { parse } from "../src/engine/format/parser.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { hitTest, anchorOf } from "../src/engine/geometry/hit.ts";
import { generationText, cacheKey } from "../src/engine/generate/result.ts";

const THETTANA = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
const diff = (a: string, b: string) => {
  const x = a.split("\n"), y = b.split("\n");
  const dp = Array.from({ length: x.length + 1 }, () => new Int32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  return { removed: x.length - dp[0][0], added: y.length - dp[0][0] };
};
const valid = (t: string) => assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);

test("move a settlement: one line changes", () => {
  const t = setAttr(setAttr(THETTANA, "harrow", "x", "1220"), "harrow", "y", "860");
  assert.deepEqual(diff(THETTANA, t), { removed: 1, added: 1 });
  assert.match(t, /harrow is settlement\(name="Harrow", kind=town, x=1220, y=860\)/);
  valid(t);
});

test("rename, add and remove attributes on one line", () => {
  let t = setAttr(THETTANA, "harrow", "name", quoted("Harrowgate"));
  t = setAttr(t, "harrow", "population", "1200");
  t = setAttr(t, "harrow", "kind", null);
  assert.match(t, /harrow is settlement\(name="Harrowgate", x=1216.4, y=858.3, population=1200\)/);
  assert.deepEqual(diff(THETTANA, t), { removed: 1, added: 1 }); valid(t);
});

test("an attribute added to a statement with no attributes", () => {
  const t = setAttr("---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nl is layer():\n  s is settlement()\n", "s", "kind", "town");
  assert.match(t, /s is settlement\(kind=town\)/);
});

test("a label's text is its first value", () => {
  const src = "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nl is layer():\n  label(\"Old\", x=1, y=2)\n";
  const t = setAttr(src, "label@9", "", quoted("New"));
  assert.match(t, /label\("New", x=1, y=2\)/); valid(t);
});

test("replace the points of a hand-drawn coast: only its block changes", () => {
  const pts = [2410, 560, 2440, 545, 2502, 571, 2511, 602, 2452, 640];
  const t = setPoints(THETTANA, "cape_vell", pts);
  const m = buildModel(parse(t).doc);
  assert.deepEqual(m.features.find((f) => f.id === "cape_vell")!.points, pts);
  const d = diff(THETTANA, t); assert.ok(d.removed <= 4 && d.added === 1, JSON.stringify(d)); valid(t);
});

test("give a feature without points its first points", () => {
  const t = setPoints(THETTANA, "inner_sea", [1500, 500, 1600, 500, 1600, 600]);
  assert.match(t, /inner_sea is sea\(name="Inner Sea", kind=sea, hint="enclosed by aurelan, opening east"\):\n    1500,500 1600,500 1600,600\n/);
  valid(t);
});

test("delete a feature with its block", () => {
  const t = deleteFeature(THETTANA, "cape_vell");
  assert.ok(!/cape_vell is landmass/.test(t));
  assert.equal(buildModel(parse(t).doc).features.find((f) => f.id === "cape_vell"), undefined);
});

test("add a feature to a layer, or to a new layer", () => {
  let t = addToLayer(THETTANA, "political", ["brask is settlement(name=\"Brask\", kind=village, x=2000, y=700)"]);
  assert.deepEqual(diff(THETTANA, t), { removed: 0, added: 1 });
  assert.equal(buildModel(parse(t).doc).features.find((f) => f.id === "brask")!.layer, "political");
  t = addToLayer(t, "notes", ["marker(x=10, y=10, text=\"Here\")"]);
  assert.match(t, /\nnotes is layer\(\):\n  marker\(x=10, y=10, text="Here"\)\n/); valid(t);
});

test("overrides of generated features: created, updated, and replaced by a delete", () => {
  let t = upsertOverride(THETTANA, "generated.forest.3", [1200, 400], [["name", quoted("Old Wood")]]);
  assert.match(t, /\noverrides:\n  edit generated.forest.3\(at="1200,400", name="Old Wood"\)\n/);
  t = upsertOverride(t, "generated.forest.3", [1200, 400], [["rank", "2"]]);
  assert.match(t, /edit generated.forest.3\(at="1200,400", name="Old Wood", rank=2\)/);
  t = upsertOverride(t, "generated.settlement.4", [900, 800], [["x", "910"], ["y", "805"]]);
  t = upsertOverride(t, "generated.forest.5", [100, 100], [], [1, 1, 2, 1, 2, 2]);
  assert.match(t, /edit generated.forest.5\(at="100,100"\):\n    1,1 2,1 2,2/);
  t = deleteGenerated(t, "generated.forest.3", [1200, 400]);
  assert.ok(!/edit generated.forest.3/.test(t)); assert.match(t, /delete generated.forest.3\(at="1200,400"\)/);
  valid(t);
  const m = buildModel(parse(t).doc);
  assert.deepEqual(m.pendingOverrides.map((o) => `${o.form} ${o.name}`).sort(), ["delete generated.forest.3", "edit generated.forest.5", "edit generated.settlement.4"]);
});

test("the cache key ignores overrides of generated features, but not of the author's own", () => {
  const a = THETTANA;
  const b = upsertOverride(a, "generated.forest.3", [1, 1], [["name", quoted("X")]]);
  assert.equal(cacheKey(generationText(a), "v"), cacheKey(generationText(b), "v"));
  const c = a + "\noverrides:\n  edit harrow(name=\"Harrowgate\")\n";
  assert.notEqual(cacheKey(generationText(a), "v"), cacheKey(generationText(c), "v"), "an edit of the author's own feature regenerates");
});

test("hit-testing: points before lines before areas; the smallest area wins", () => {
  const m = buildModel(parse(THETTANA).doc);
  const harrow = m.features.find((f) => f.id === "harrow")!;
  assert.equal(hitTest(m.features, harrow.points[0] + 2, harrow.points[1], 8)!.id, "harrow");
  const lake = m.features.find((f) => f.id === "mirror")!; const [lx, ly] = anchorOf(lake)!;
  assert.equal(hitTest(m.features, lx, ly, 1)!.id, "mirror", "a lake inside Aurelan wins over Aurelan");
  assert.equal(hitTest(m.features, 4000, 100, 5), null);
});

test("map edits on generated features become overrides that re-attach after regeneration (ADR 0006)", async () => {
  const { renameFeature, moveFeature, deleteFeatureOnMap } = await import("../src/engine/format/featureEdit.ts");
  const { generate, withGenerated } = await import("../src/engine/generate/pipeline.ts");
  const INTENT = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Intent/intent-world.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const m = buildModel(parse(INTENT).doc); const gen = generate(m); const mm = withGenerated(m, gen);
  const forest = mm.features.find((f) => f.id === "generated.forest.2")!;
  const town = mm.features.find((f) => f.type === "settlement" && f.section === "generated")!;
  const river = mm.features.find((f) => f.id === "generated.river.3")!;
  let t = (renameFeature(INTENT, forest, "Old Wood") as { text: string }).text;
  t = (moveFeature(t, town, 10, -5) as { text: string }).text;
  t = (deleteFeatureOnMap(t, river) as { text: string }).text;
  assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);
  // the generated content is the same (the cache key ignores these overrides), and the edits apply
  const m2 = buildModel(parse(t).doc); const mm2 = withGenerated(m2, gen);
  assert.equal(mm2.features.find((f) => f.id === forest.id)!.label, "Old Wood");
  assert.deepEqual(mm2.features.find((f) => f.id === town.id)!.points, [town.points[0] + 10, town.points[1] - 5].map((v) => Math.round(v * 10) / 10));
  assert.equal(mm2.features.find((f) => f.id === river.id), undefined);
  assert.deepEqual(mm2.orphanOverrides, []);
  assert.equal(cacheKey(generationText(t), "v"), cacheKey(generationText(INTENT), "v"));
});

test("map edits on the author's own features change the file in place; inherited ones are refused", async () => {
  const { moveFeature, renameFeature, deleteFeatureOnMap } = await import("../src/engine/format/featureEdit.ts");
  const m = buildModel(parse(THETTANA).doc);
  const harrow = m.features.find((f) => f.id === "harrow")!;
  const t = (moveFeature(THETTANA, harrow, 4, 2) as { text: string }).text;
  assert.match(t, /harrow is settlement\(name="Harrow", kind=town, x=1220.4, y=860.3\)/);
  const cape = m.features.find((f) => f.id === "cape_vell")!;
  const t2 = (moveFeature(THETTANA, cape, 10, 0) as { text: string }).text;
  assert.equal(buildModel(parse(t2).doc).features.find((f) => f.id === "cape_vell")!.points[0], Math.round((cape.points[0] + 10) * 10) / 10);
  assert.match((renameFeature(THETTANA, cape, "Vell Head") as { text: string }).text, /cape_vell is landmass\(name="Vell Head"/);
  const t3 = (deleteFeatureOnMap(THETTANA, cape) as { text: string }).text;
  assert.ok(!/cape_vell is landmass/.test(t3));
  // vell_port still says near=cape_vell: the problems list shows the broken reference
  assert.ok(check(t3).problems.some((p) => p.code === "ZYXM025" && /cape_vell/.test(p.message)));
  const CITY = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Thettana/cities/zyx.zyxm"), "utf8");
  const coast = buildModel(parse(CITY).doc).features.find((f) => f.section === "inherited")!;
  assert.ok("refused" in moveFeature(CITY, coast, 1, 1));
});
