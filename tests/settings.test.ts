// Text edits behind the generation panel (issue #10): each option is one line of the map's text, and every other
// line stays as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setFront, getFront, setWorldSetting, worldSettingsOf, generateCount, setGenerateCount, wallGates, setWallGates, toRandomWorld } from "../src/engine/format/settings.ts";
import { check } from "../src/engine/format/validator.ts";

const MAP = ["---", "zyxm: 0.1", "name: Test", "level: world", "seed: 3", "size: 4096 x 2048", "---", "", "intent:", '  "A sea of islands."', "", "water is layer():", "  generate river(count=4)", ""].join("\n");

test("frontmatter lines are set, changed and removed", () => {
  const a = setFront(MAP, "show", "states, towns");
  assert.equal(getFront(a, "show"), "states, towns");
  assert.ok(a.includes("size: 4096 x 2048\nshow: states, towns\n---"));
  const b = setFront(a, "show", "towns");
  assert.equal(getFront(b, "show"), "towns");
  assert.equal(setFront(b, "show", null), MAP);
  assert.equal(getFront(MAP, "missing"), null);
});

test("a world setting makes the section after the intent, and the last one removed takes it away", () => {
  const a = setWorldSetting(MAP, "states", "6");
  assert.deepEqual(worldSettingsOf(a), { states: "6" });
  assert.ok(a.indexOf("world:") > a.indexOf("A sea of islands.") && a.indexOf("world:") < a.indexOf("water is"));
  const b = setWorldSetting(a, "cultures", "9");
  assert.deepEqual(worldSettingsOf(b), { states: "6", cultures: "9" });
  const c = setWorldSetting(b, "states", "12");
  assert.deepEqual(worldSettingsOf(c), { states: "12", cultures: "9" });
  assert.equal(setWorldSetting(setWorldSetting(c, "states", null), "cultures", null), MAP);
  assert.equal(check(c).problems.filter((d) => d.severity === "error").length, 0);
});

test("CRLF text keeps its line endings", () => {
  const crlf = MAP.replace(/\n/g, "\r\n");
  const a = setWorldSetting(setFront(crlf, "show", "towns"), "states", "6");
  assert.ok(!/[^\r]\n/.test(a));
});

test("generate counts and wall gates are read and written", () => {
  assert.equal(generateCount(MAP, "district"), null);
  const a = setGenerateCount(MAP, "district", 5);
  assert.equal(generateCount(a, "district"), 5);
  assert.equal(generateCount(setGenerateCount(a, "district", 8), "district"), 8);
  assert.equal(wallGates(MAP), null);
  const w = setWallGates(MAP, 4);
  assert.equal(wallGates(w), 4);
  assert.equal(wallGates(setWallGates(w, 6)), 6);
});

test("a world that draws its own land becomes a random world: land and requests go, drawn things and the intent stay", async () => {
  const { buildModel } = await import("../src/engine/model/map.ts");
  const { isRandomWorld } = await import("../src/engine/generate/pipeline.ts");
  const own = ["---", "zyxm: 0.1", "name: Own", "level: world", "seed: 3", "size: 4096 x 2048", "---", "", "intent:", '  "Two continents."', "",
    "terrain is layer():", '  heartland is landmass(name="Eldmoor", size=large, region=west)', "  generate landmass(count=2)",
    '  peaks is mountain-range(name="Teeth", on=heartland)', "",
    "political is layer():", '  capital is settlement(name="Capital", kind=capital, on=heartland)', '  road_1 is road(from=capital, to=capital)',
    '  inn is settlement(name="Inn", kind=village, x=100, y=100)', "",
    "story is layer():", '  note is label("Here be dragons", x=200, y=200)', "",
    "overrides:", '  edit generated.settlement.3(name="X", at="5,5")', ""].join("\n");
  const t = toRandomWorld(own);
  assert.ok(t.includes('"Two continents."') && t.includes("Here be dragons") && t.includes('name="Inn"'));
  for (const gone of ["landmass", "Teeth", "Capital", "road_1", "overrides:", "generate"]) assert.ok(!t.includes(gone), gone);
  const { doc, problems } = check(t);
  assert.deepEqual(problems.filter((p) => p.severity === "error"), []);
  assert.ok(isRandomWorld(buildModel(doc)));
  assert.equal(toRandomWorld(own.replace(/\n/g, "\r\n")), t.replace(/\n/g, "\r\n"));
});
