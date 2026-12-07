import { test } from "node:test";
import assert from "node:assert/strict";
import { projectOf, resolveMapLink, linkFor, normalise, checkProjectFile } from "../src/engine/project.ts";

// Two projects that both have world.zyxm and a capital map, plus a standalone map.
const paths = [
  "Books/A/A.zyxmaps", "Books/A/world.zyxm", "Books/A/cities/capital.zyxm",
  "Games/B/B.zyxmaps", "Games/B/world.zyxm", "Games/B/cities/capital.zyxm", "Games/B/old/capital.zyxm",
  "Loose/sketch.zyxm",
];

test("a map belongs to the nearest project folder", () => {
  assert.equal(projectOf("Books/A/cities/capital.zyxm", paths), "Books/A");
  assert.equal(projectOf("Games/B/world.zyxm", paths), "Games/B");
  assert.equal(projectOf("Loose/sketch.zyxm", paths), null);
});

test("same names in two projects do not clash", () => {
  assert.deepEqual(resolveMapLink("world", "Books/A/cities/capital.zyxm", paths), { result: "ok", path: "Books/A/world.zyxm" });
  assert.deepEqual(resolveMapLink("world", "Games/B/cities/capital.zyxm", paths), { result: "ok", path: "Games/B/world.zyxm" });
  assert.deepEqual(resolveMapLink("capital", "Books/A/world.zyxm", paths), { result: "ok", path: "Books/A/cities/capital.zyxm" });
});

test("ambiguous, path-qualified, missing and outside links", () => {
  assert.equal(resolveMapLink("capital", "Games/B/world.zyxm", paths).result, "ambiguous");
  assert.deepEqual(resolveMapLink("cities/capital", "Games/B/world.zyxm", paths), { result: "ok", path: "Games/B/cities/capital.zyxm" });
  assert.deepEqual(resolveMapLink("old/capital.zyxm", "Games/B/world.zyxm", paths), { result: "ok", path: "Games/B/old/capital.zyxm" });
  assert.equal(resolveMapLink("nowhere", "Games/B/world.zyxm", paths).result, "missing");
  assert.equal(resolveMapLink("../../Books/A/world", "Games/B/world.zyxm", paths).result, "outside");
});

test("links are written short when unique, as paths when not", () => {
  assert.equal(linkFor("Books/A/world.zyxm", "Books/A/cities/capital.zyxm", paths), "capital");
  assert.equal(linkFor("Games/B/world.zyxm", "Games/B/cities/capital.zyxm", paths), "cities/capital");
});

test("normalise and project file checks", () => {
  assert.equal(normalise("a/./b/../c"), "a/c"); assert.equal(normalise("../x"), null);
  assert.equal(checkProjectFile('{"zyxmaps":1,"id":"x","name":"A","root":"world.zyxm"}').problems.length, 0);
  assert.match(checkProjectFile("{nope").problems[0], /not valid JSON/);
  assert.match(checkProjectFile('{"zyxmaps":2,"id":"x","name":"A"}').problems.join(" "), /format version.*root/);
});
