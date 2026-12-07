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
  const key = { name: "generated.forest.3", at: "1200,400" }; // the edit that applies to the forest (Feature.appliedEdits)
  t = upsertOverride(t, "generated.forest.3", [1200, 400], [["rank", "2"]], undefined, key);
  assert.match(t, /edit generated.forest.3\(at="1200,400", name="Old Wood", rank=2\)/);
  t = upsertOverride(t, "generated.settlement.4", [900, 800], [["x", "910"], ["y", "805"]]);
  t = upsertOverride(t, "generated.forest.5", [100, 100], [], [1, 1, 2, 1, 2, 2]);
  assert.match(t, /edit generated.forest.5\(at="100,100"\):\n    1,1 2,1 2,2/);
  t = deleteGenerated(t, "generated.forest.3", [1200, 400], [key]);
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

test("freehand strokes are simplified; straight runs collapse, corners stay", async () => {
  const { simplifyOpen } = await import("../src/engine/geometry/simplify.ts");
  const stroke: number[] = []; for (let i = 0; i <= 50; i++) stroke.push(i, 0.1 * Math.sin(i)); for (let i = 1; i <= 50; i++) stroke.push(50, i);
  const s = simplifyOpen(stroke, 0.5);
  assert.deepEqual(s, [0, 0, 50, 0.1 * Math.sin(50), 50, 50].map((v) => v));
});

test("flow downhill: from high ground the path runs down to the sea", async () => {
  const { heightGrid, downhillPath } = await import("../src/engine/geometry/downhill.ts");
  const { generate } = await import("../src/engine/generate/pipeline.ts");
  const INTENT = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/TestMaps/Intent/intent-world.zyxm"), "utf8");
  const m = buildModel(parse(INTENT).doc); const t = generate(m).terrain;
  const grid = heightGrid(t, m.width, m.height);
  // start at the highest land cell
  let best = 0; for (let i = 0; i < t.height.length; i++) if (t.height[i] > t.height[best]) best = i;
  const [x, y] = [t.polys[t.starts[best]], t.polys[t.starts[best] + 1]];
  const p = downhillPath(grid, x, y);
  assert.ok(p.length >= 8, `${p.length / 2} points`);
  const at = (k: number) => Math.floor(p[k + 1] / grid.cell) * grid.cols + Math.floor(p[k] / grid.cell);
  assert.ok(grid.h[at(p.length - 2)] < 20, "ends in the sea");
  for (let k = 4; k < p.length; k += 2) assert.ok(grid.filled[at(k)] <= grid.filled[at(k - 2)] + 1e-6, "never climbs (over filled depressions)");
  assert.deepEqual(downhillPath(grid, 5, 5), [], "no river from the sea");
});

test("a drawn line goes into its layer with a fresh id; its points can be moved and removed", async () => {
  const { addLine, moveVertex, removeVertex } = await import("../src/engine/format/featureEdit.ts");
  const a = addLine(THETTANA, "river", [1000, 500, 1050, 540, 1100, 600]);
  assert.equal(a.id, "river_1");
  assert.match(a.text, /water is layer\(\):[\s\S]*\n  river_1 is river\(\):\n    1000,500 1050,540 1100,600\n/);
  const b = addLine(a.text, "road", [10, 10, 20, 20], [["kind", "sea-route"]]);
  assert.equal(b.id, "road_1"); assert.match(b.text, /\nroads is layer\(\):\n  road_1 is road\(kind=sea-route\):\n    10,10 20,20\n/);
  valid(b.text);
  const m = buildModel(parse(b.text).doc); const r = m.features.find((f) => f.id === "river_1")!;
  const c = (moveVertex(b.text, r, 1, 1060, 545) as { text: string }).text;
  assert.match(c, /river_1 is river\(\):\n    1000,500 1060,545 1100,600\n/);
  const r2 = buildModel(parse(c).doc).features.find((f) => f.id === "river_1")!;
  assert.match((removeVertex(c, r2, 1) as { text: string }).text, /river_1 is river\(\):\n    1000,500 1100,600\n/);
  assert.ok("refused" in removeVertex(b.text, m.features.find((f) => f.id === "road_1")!, 0), "a line keeps at least 2 points");
});

test("a line override carries its start, middle and end; of two roads through at=, the one with those ends wins (ADR 0006, M3)", async () => {
  const { matchOverride } = await import("../src/engine/generate/pipeline.ts");
  const { deleteFeatureOnMap } = await import("../src/engine/format/featureEdit.ts");
  const road = (id: string, points: number[]) => ({ id, type: "road", label: "", section: "generated" as const, layer: null, kind: "line" as const, points, rank: 3, hidden: false, attrs: {}, line: 0 });
  // two roads share the stretch through 100,100; road A runs west to east, road B north to south
  const A = road("generated.road.1", [0, 100, 100, 100, 200, 100]), B = road("generated.road.2", [100, 0, 100, 100, 100, 200]);
  const t = (deleteFeatureOnMap(THETTANA, A) as { text: string }).text;
  assert.match(t, /delete generated\.road\.1\(at="0,100 100,100 200,100"\)/);
  valid(t);
  const o = buildModel(parse(t).doc).pendingOverrides[0];
  // after regeneration the ids have swapped: the override still finds the west-east road
  const A2 = { ...A, id: "generated.road.2" }, B2 = { ...B, id: "generated.road.1" };
  assert.equal(matchOverride(o, [B2, A2], 80)?.points.join(), A.points.join());
  // nothing within the tolerance: orphaned, even though a feature with the same id exists far away
  const far = { ...A, points: [3000, 1500, 3100, 1500, 3200, 1500] };
  assert.equal(matchOverride(o, [far], 80), undefined);
});

test("keep as hand-drawn: the feature moves into its layer as shown, its overrides go; a road also gets a delete", async () => {
  const { keepAsDrawn, renameFeature } = await import("../src/engine/format/featureEdit.ts");
  const { generate, withGenerated } = await import("../src/engine/generate/pipeline.ts");
  const m = buildModel(parse(THETTANA).doc); const gen = generate(m); const shown = withGenerated(m, gen).features;
  const v = shown.find((f) => f.section === "generated" && f.type === "settlement")!;
  let t = (renameFeature(THETTANA, v, "Thornwick") as { text: string }).text;
  const v2 = withGenerated(buildModel(parse(t).doc), gen).features.find((f) => f.id === v.id)!;
  const k = keepAsDrawn(t, v2) as { text: string; id: string };
  assert.equal(k.id, "settlement_1");
  assert.ok(k.text.includes(`\n  settlement_1 is settlement(name="Thornwick", kind=${v.attrs.kind}, x=`), "kept with its name and kind");
  assert.ok(!k.text.includes(v.id + "("), "no override of it is left");
  valid(k.text);
  const road = shown.find((f) => f.section === "generated" && f.type === "road")!;
  const r = keepAsDrawn(THETTANA, road) as { text: string; id: string };
  assert.match(r.text, /\nroads is layer\(\):\n  road_1 is road\(/);
  assert.ok(r.text.includes(`delete ${road.id}(at="`), "a kept road: the generated one is deleted");
  valid(r.text);
  assert.ok("refused" in keepAsDrawn(THETTANA, m.features.find((f) => f.id === "harrow")!));
});

test("an orphaned override can be removed, or re-attached to another feature", async () => {
  const { removeOverrideAt, retargetOverride } = await import("../src/engine/format/edit.ts");
  const t = THETTANA.trimEnd() + '\n\noverrides:\n  edit generated.settlement.99(at="10,10", name="Lost")\n  delete generated.river.98(at="20,20")\n';
  const n = t.split("\n").findIndex((l) => l.includes("settlement.99")) + 1;
  const removed = removeOverrideAt(t, n);
  assert.doesNotMatch(removed, /settlement\.99/); assert.match(removed, /delete generated\.river\.98/);
  const moved = retargetOverride(t, n, "generated.settlement.3", [1234.5, 678.9])!;
  assert.match(moved, /\n  edit generated\.settlement\.3\(at="1234\.5,678\.9", name="Lost"\)\n/);
  valid(moved);
});

test("after a regeneration renumbers ids, an edit changes the override that applies to the feature, not the one named like it", async () => {
  const { renameFeature, keepAsDrawn } = await import("../src/engine/format/featureEdit.ts");
  // "edit generated.settlement.21" applies (by at=) to the village now called generated.settlement.7
  const t = THETTANA.trimEnd() + '\n\noverrides:\n  edit generated.settlement.21(at="1000,600", name="Thornwick")\n';
  const village = (id: string, x: number, y: number, applied?: { name: string; at: string }[]) => ({ id, type: "settlement", label: "", section: "generated" as const, layer: null, kind: "point" as const, points: [x, y], rank: 4, hidden: false, attrs: { kind: "village" }, line: 0, appliedEdits: applied });
  const other = village("generated.settlement.21", 2000, 1200); // a different village, which now has that id
  const renamed = (renameFeature(t, other, "Elmstead") as { text: string }).text;
  assert.match(renamed, /edit generated\.settlement\.21\(at="1000,600", name="Thornwick"\)/, "Thornwick's override is untouched");
  assert.match(renamed, /edit generated\.settlement\.21\(at="2000,1200", name="Elmstead"\)/, "a new override for the other village");
  valid(renamed);
  const thorn = village("generated.settlement.7", 1001, 601, [{ name: "generated.settlement.21", at: "1000,600" }]);
  const again = (renameFeature(t, thorn, "Thornbury") as { text: string }).text;
  assert.match(again, /edit generated\.settlement\.21\(at="1000,600", name="Thornbury"\)/, "its own override is updated");
  const kept = keepAsDrawn(renamed, other) as { text: string };
  assert.match(kept.text, /name="Thornwick"/, "keeping the other village leaves Thornwick's override");
});
