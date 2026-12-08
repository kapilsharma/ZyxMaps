// Land moved with what is on it (shift=): the outline, relief and generated contents move together, and
// edits made afterwards stay attached through regeneration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../src/engine/format/validator.ts";
import { buildModel, type Feature, type MapModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { generationText, toResult, type GenResult } from "../src/engine/generate/result.ts";
import { contentsOf } from "../src/engine/generate/shift.ts";
import { moveFeature, moveLand, renameFeature } from "../src/engine/format/featureEdit.ts";

const WORLD = `---
zyxm: 0.1
name: Shiftland
level: world
seed: 70916
size: 2048 x 1024
---

terrain is layer():
  heartland is landmass(name="Eldmoor", size=large, region=west)
  generate landmass(count=2, size=small)
  generate forest(count=6)

water is layer():
  generate river(count=20)

political is layer():
  capital is settlement(name="Capital", kind=capital, on=heartland)
  hold is settlement(name="Hold", kind=fort, x=500, y=500)
  generate settlement(count=30, kind=village)
`;

let cached: GenResult | null = null;
const shown = (text: string): MapModel => {
  const m = buildModel(check(text).doc);
  cached ??= toResult(generate(m));
  return withGenerated(m, cached);
};
const centre = (f: Feature) => { let x = 0, y = 0; const n = f.points.length / 2; for (let i = 0; i < f.points.length; i += 2) { x += f.points[i]; y += f.points[i + 1]; } return [x / n, y / n]; };
const valid = (t: string) => assert.deepEqual(check(t).problems.filter((p) => p.severity === "error"), []);

/** A generated island that has something generated on it. */
function island(m: MapModel): { land: Feature; on: Feature[] } {
  for (const land of m.features.filter((f) => f.type === "landmass" && f.section === "generated" && f.kind === "area")) {
    const on = contentsOf(land, m.features);
    if (on.length) return { land, on };
  }
  throw new Error("no generated island with contents");
}

test("moving an island moves its outline, relief and what was generated on it; nothing else", () => {
  const before = shown(WORLD);
  const { land, on } = island(before);
  const r = moveLand(WORLD, land, before.features, 150, -40); assert.ok("text" in r);
  valid(r.text);
  assert.match(r.text, new RegExp(`edit ${land.id.replace(/\./g, "\\.")}\\(at="[^"]+", shift="150,-40"\\)`));
  const after = shown(r.text);
  assert.equal(generationText(r.text), generationText(WORLD), "the same generation: only an override was added");
  const moved = after.features.find((f) => f.id === land.id)!;
  assert.deepEqual(centre(moved).map(Math.round), [Math.round(centre(land)[0] + 150), Math.round(centre(land)[1] - 40)]);
  for (const f of on) {
    const g = after.features.find((x) => x.id === f.id)!;
    assert.ok(Math.abs(g.points[0] - f.points[0] - 150) < 1e-6 && Math.abs(g.points[1] - f.points[1] + 40) < 1e-6, `${f.id} moved with the land`);
  }
  const other = before.features.find((f) => f.type === "landmass" && f !== land && f.kind === "area")!;
  assert.deepEqual(after.features.find((f) => f.id === other.id)!.points, other.points);
  assert.notDeepEqual(after.terrain!.polys, before.terrain!.polys, "relief cells moved");
  assert.equal(before.terrain!.polys, cached!.terrain!.polys, "the cached result is never changed");
});

test("moving it again adds to the shift; edits on the moved island stay attached", () => {
  const before = shown(WORLD);
  const { land, on } = island(before);
  let t = (moveLand(WORLD, land, before.features, 150, -40) as { text: string }).text;
  let m = shown(t);
  t = (moveLand(t, m.features.find((f) => f.id === land.id)!, m.features, 10, 10) as { text: string }).text;
  assert.match(t, /shift="160,-30"/);
  assert.equal((t.match(/shift=/g) ?? []).length, 1, "one override for the land");
  m = shown(t);
  // rename and move something on the moved island: it lands where it was dragged
  const thing = m.features.find((f) => f.id === on[0].id)!;
  t = (renameFeature(t, thing, "Driftwood") as { text: string }).text;
  m = shown(t); const named = m.features.find((f) => f.label === "Driftwood");
  assert.ok(named, "the rename is attached after the land moved");
  t = (moveFeature(t, named!, 5, 5) as { text: string }).text;
  m = shown(t); const again = m.features.find((f) => f.label === "Driftwood")!;
  assert.ok(Math.abs(again.points[0] - named!.points[0] - 5) < 0.2 && Math.abs(again.points[1] - named!.points[1] - 5) < 0.2, "moved by the drag, not by the land's shift twice");
  assert.deepEqual(m.orphanOverrides, []);
});

test("a requested continent gets shift= on its own line; the author's places on it move in the text", () => {
  const before = shown(WORLD);
  const land = before.features.find((f) => f.id === "heartland")!;
  const hold = before.features.find((f) => f.id === "hold")!;
  assert.ok(contentsOf(land, before.features).includes(hold), "the test fort stands on Eldmoor");
  const r = moveLand(WORLD, land, before.features, -20, 30); assert.ok("text" in r);
  assert.match(r.text, /heartland is landmass\(name="Eldmoor", size=large, region=west, shift="-20,30"\)/);
  assert.match(r.text, /hold is settlement\(name="Hold", kind=fort, x=480, y=530\)/);
  assert.match(r.text, /capital is settlement\(name="Capital", kind=capital, on=heartland\)/, "the generator's placement moves with the shift instead");
  assert.equal(generationText(r.text).replace("x=480, y=530", "x=500, y=500"), generationText(WORLD), "shift= is not part of what is generated");
  const after = shown(r.text);
  const cap0 = before.features.find((f) => f.id === "capital")!, cap1 = after.features.find((f) => f.id === "capital")!;
  assert.deepEqual([cap1.points[0] - cap0.points[0], cap1.points[1] - cap0.points[1]].map((v) => Math.round(v)), [-20, 30]);
});

test("shift must be one dx,dy pair", () => {
  const t = WORLD.replace("region=west)", 'region=west, shift="east")');
  assert.ok(check(t).problems.some((p) => p.code === "ZYXM022" && /shift/.test(p.message)));
  valid(WORLD.replace("region=west)", 'region=west, shift="-12.5,40"'.concat(")")));
});
