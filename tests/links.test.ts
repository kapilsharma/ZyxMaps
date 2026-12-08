// Links in a map's text (M5): found by kind and position, rewritten on renames.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findLinks, noteTargets, rewriteLinks } from "../src/engine/links.ts";

const read = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, "fixtures/TestMaps/Thettana", p), "utf8").replace(/\r\n/g, "\n");
const TH = read("thettana.zyxm"), ZYX = read("cities/zyx.zyxm");

test("note links and map links in the test maps", () => {
  assert.deepEqual([...noteTargets(TH).keys()].sort(), ["Aurelan", "Book 1 - Chapter 1", "Book 1 - Chapter 3", "Silverrun", "Zyx (city)"]);
  const maps = findLinks(TH).filter((l) => l.kind === "map").map((l) => l.target);
  assert.deepEqual(maps, ["cities/zyx", "cities/zyx"], "a settlement's submap= and the submap line");
  const z = findLinks(ZYX);
  assert.deepEqual(z.filter((l) => l.kind === "map").map((l) => l.target), ["thettana", "thettana", "old-town"]);
  assert.deepEqual(z.filter((l) => l.kind === "note").map((l) => l.target), ["The Gilded Eel", "Book 1 - Chapter 2"]);
});

test("rewriting keeps headings and aliases, and only the kind asked for", () => {
  const t = 'a is settlement(note=[[Chapter 3#The storm|storm]], submap=[[Chapter 3]])\nb is marker(note=[[Chapter 3]], x=1, y=2)';
  const r = rewriteLinks(t, "note", (x) => (x === "Chapter 3" ? "Book 1/Chapter 3" : null));
  assert.equal(r, 'a is settlement(note=[[Book 1/Chapter 3#The storm|storm]], submap=[[Chapter 3]])\nb is marker(note=[[Book 1/Chapter 3]], x=1, y=2)');
  assert.equal(rewriteLinks(t, "note", () => null), t);
  const m = rewriteLinks(ZYX, "map", (x) => (x === "thettana" ? "worlds/thettana" : null));
  assert.match(m, /\nparent: \[\[worlds\/thettana\]\]\n/); assert.match(m, /inherited\(from=\[\[worlds\/thettana\]\]/);
  assert.equal(m.length, ZYX.length + 2 * "worlds/".length);
});

test("linking a feature to a note, and unlinking it", async () => {
  const { setNote } = await import("../src/engine/format/featureEdit.ts");
  const { buildModel } = await import("../src/engine/model/map.ts");
  const { parse } = await import("../src/engine/format/parser.ts");
  const { check } = await import("../src/engine/format/validator.ts");
  const m = buildModel(parse(TH).doc);
  const harrow = m.features.find((f) => f.id === "harrow")!;
  let t = (setNote(TH, harrow, "Book 1/Chapter 5") as { text: string }).text;
  assert.match(t, /harrow is settlement\([^)]*note=\[\[Book 1\/Chapter 5\]\]/);
  assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);
  t = (setNote(t, buildModel(parse(t).doc).features.find((f) => f.id === "harrow")!, null) as { text: string }).text;
  assert.equal(t, TH);
  // a generated village: the note goes in its override, and comes out of it again
  const village = { id: "generated.settlement.4", type: "settlement", label: "Elm", section: "generated" as const, layer: null, kind: "point" as const, points: [900, 800], rank: 4, hidden: false, attrs: {}, line: 0 };
  const g = (setNote(TH, village, "Elm") as { text: string }).text;
  assert.match(g, /edit generated\.settlement\.4\(at="900,800", note=\[\[Elm\]\]\)/);
  const back = (setNote(g, { ...village, appliedEdits: [{ name: "generated.settlement.4", at: "900,800" }] }, null) as { text: string }).text;
  assert.match(back, /edit generated\.settlement\.4\(at="900,800"\)/);
});

test("the zyxmap code block: a map, an area, a height; mistakes explained", async () => {
  const { parseEmbed } = await import("../src/engine/embed.ts");
  assert.deepEqual(parseEmbed("map: [[thettana]]\narea: 1179 602 64 40\nheight: 360px\nnames: all"), { spec: { map: "thettana", area: [1179, 602, 64, 40], height: 360, allNames: true } });
  assert.deepEqual(parseEmbed("map: TestMaps/Thettana/thettana.zyxm  # the world"), { spec: { map: "TestMaps/Thettana/thettana.zyxm", allNames: false } });
  assert.match((parseEmbed("area: 1 2 3") as { error: string }).error, /area is "x y width height"/);
  assert.match((parseEmbed("area: 1 2 3 4") as { error: string }).error, /Say which map/);
  assert.match((parseEmbed("map: [[x]]\nzoom: 3") as { error: string }).error, /Unknown setting `zoom`/);
});

test("a map's move rewrites the map: lines of zyxmap blocks in notes, and nothing else", async () => {
  const { rewriteEmbedMaps } = await import("../src/engine/embed.ts");
  const note = "See [[TestMaps/Thettana/cities/zyx]] here.\n\n```zyxmap\nmap: [[TestMaps/Thettana/cities/zyx]]\narea: 1 2 3 4\n```\n\n```zyxmap\nmap: TestMaps/Thettana/cities/zyx.zyxm  # by path\n```\n\n```js\nmap: [[TestMaps/Thettana/cities/zyx]]\n```\n";
  const out = rewriteEmbedMaps(note, (t) => (t.replace(/\.zyxm$/, "") === "TestMaps/Thettana/cities/zyx" ? "TestMaps/Thettana/cities/zyx-city" + (t.endsWith(".zyxm") ? ".zyxm" : "") : null));
  assert.equal(out, note.replace("```zyxmap\nmap: [[TestMaps/Thettana/cities/zyx]]", "```zyxmap\nmap: [[TestMaps/Thettana/cities/zyx-city]]").replace("map: TestMaps/Thettana/cities/zyx.zyxm  # by path", "map: TestMaps/Thettana/cities/zyx-city.zyxm  # by path"));
});
