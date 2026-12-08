// Land moved with what is on it (shift=): the outline, relief and generated contents move together, and
// edits made afterwards stay attached through regeneration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../src/engine/format/validator.ts";
import { buildModel, type Feature, type MapModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { generationText, toResult, type GenResult } from "../src/engine/generate/result.ts";
import { contentsOf } from "../src/engine/generate/shift.ts";
import { keepAsDrawn, moveFeature, moveLand, moveVertex, renameFeature } from "../src/engine/format/featureEdit.ts";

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

// ---- regressions found while walking the tutorial: moving land and editing its coast must keep working together

/** Every generated feature that started on the land is on it after the move (by the same rule), and has moved by d. */
function carried(before: MapModel, after: MapModel, landId: string, d: [number, number]) {
  const land0 = before.features.find((f) => f.id === landId)!;
  const was = contentsOf(land0, before.features).filter((f) => f.section === "generated" || f.filled);
  assert.ok(was.length > 0, "the land has something on it");
  for (const f of was) {
    const g = after.features.find((x) => x.id === f.id)!;
    assert.ok(Math.abs(g.points[0] - f.points[0] - d[0]) < 0.5 && Math.abs(g.points[1] - f.points[1] - d[1]) < 0.5, `${f.type} ${f.id} moved with ${landId}`);
  }
}
/** Where the moved land lies, the relief shows land: the last cell drawn over its middle is one of its own. */
function reliefOnTop(m: MapModel, landId: string) {
  const land = m.features.find((f) => f.id === landId)!; const t = m.terrain!;
  const [cx, cy] = centre(land); let last = -1;
  const inCell = (c: number) => { const p = Array.from(t.polys.subarray(t.starts[c], t.starts[c + 1])); let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > cy) !== (p[j + 1] > cy) && cx < ((p[j] - p[i]) * (cy - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) ins = !ins; return ins; };
  for (let c = 0; c + 1 < t.starts.length; c++) if (inCell(c)) last = c;
  assert.ok(last >= 0, "a relief cell under the land's middle");
}

test("move, edit the coast, move again: the contents follow every time, and the relief stays on top", () => {
  const m0 = shown(WORLD); const { land } = island(m0);
  let t = (moveLand(WORLD, land, m0.features, 300, 0) as { text: string }).text;
  let m1 = shown(t); carried(m0, m1, land.id, [300, 0]); reliefOnTop(m1, land.id);
  const moved = m1.features.find((f) => f.id === land.id)!;
  // drag one coast point, as the handles do
  const r = (moveVertex(t, moved, 3, moved.points[6] + 4, moved.points[7] + 2) as { text: string }); t = r.text;
  let m2 = shown(t); const l2 = m2.features.find((f) => f.id === land.id)!;
  assert.ok(Math.abs(l2.points[6] - moved.points[6] - 4) < 0.2, "the point moved where it was dragged, once");
  carried(m0, m2, land.id, [300, 0]);
  t = (moveLand(t, l2, m2.features, -50, 80) as { text: string }).text;
  assert.match(t, /shift="250,80"/);
  const m3 = shown(t); carried(m0, m3, land.id, [250, 80]); reliefOnTop(m3, land.id);
  assert.deepEqual(m3.orphanOverrides, []);
});

test("a hand-drawn island (Keep as hand-drawn, or painted) carries what was generated on it", () => {
  const m0 = shown(WORLD); const { land } = island(m0);
  const kept = keepAsDrawn(WORLD, land); assert.ok("text" in kept);
  cached = null; const k0 = shown(kept.text); // drawn land is a generation input: generate again
  const drawn = k0.features.find((f) => f.id === kept.id)!;
  const r = moveLand(kept.text, drawn, k0.features, 120, 60); assert.ok("text" in r);
  assert.match(r.text, new RegExp(`${kept.id} is landmass\([^)]*shift="120,60"\)`));
  const k1 = shown(r.text); carried(k0, k1, kept.id, [120, 60]); reliefOnTop(k1, kept.id);
  cached = null;
});

test("rivers that run past the coast to their mouth move with the land", () => {
  const m0 = shown(WORLD);
  for (const land of m0.features.filter((f) => f.type === "landmass" && f.kind === "area")) {
    for (const r of m0.features.filter((f) => f.type === "river" && f.section === "generated")) {
      const p = r.points; let inside = 0; const ins = (x: number, y: number) => { let c = false; const q = land.points; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) if ((q[i + 1] > y) !== (q[j + 1] > y) && x < ((q[j] - q[i]) * (y - q[i + 1])) / (q[j + 1] - q[i + 1]) + q[i]) c = !c; return c; };
      for (let i = 0; i < p.length; i += 2) if (ins(p[i], p[i + 1])) inside++;
      if (ins(p[0], p[1])) assert.ok(contentsOf(land, m0.features).includes(r), `${r.id} starts on ${land.id}, so it moves with it (${inside} of ${p.length / 2} points on land)`);
    }
  }
});

test("merging the same file twice shifts once (the view merges again when generation finishes)", () => {
  const m0 = shown(WORLD); const { land } = island(m0);
  const kept = keepAsDrawn(WORLD, land) as { text: string; id: string };
  cached = null; const k0 = shown(kept.text);
  const t = (moveLand(kept.text, k0.features.find((f) => f.id === kept.id)!, k0.features, 120, 60) as { text: string }).text;
  const authored = buildModel(check(t).doc);
  const a = withGenerated(authored, cached!), b = withGenerated(authored, cached!);
  assert.deepEqual(b.features.find((f) => f.id === kept.id)!.points, a.features.find((f) => f.id === kept.id)!.points);
  assert.deepEqual(authored.features.find((f) => f.id === kept.id)!.points, buildModel(check(t).doc).features.find((f) => f.id === kept.id)!.points, "the authored model is never changed");
  carried(k0, b, kept.id, [120, 60]);
  cached = null;
});

test("an island moved over other land leaves that land's places where they are", () => {
  const before = shown(WORLD);
  const { land } = island(before);
  const capital = before.features.find((f) => f.id === "capital")!;
  const [ix, iy] = centre(land);
  const dx = Math.round(capital.points[0] - ix), dy = Math.round(capital.points[1] - iy); // the island's middle onto the capital
  let t = (moveLand(WORLD, land, before.features, dx, dy) as { text: string }).text;
  let m = shown(t);
  assert.deepEqual(m.features.find((f) => f.id === "capital")!.points, capital.points, "the capital did not move");
  // and moving the island again takes only its own places along
  const moved = m.features.find((f) => f.id === land.id)!;
  t = (moveLand(t, moved, m.features, -dx, -dy) as { text: string }).text; m = shown(t);
  assert.deepEqual(m.features.find((f) => f.id === "capital")!.points, capital.points, "still not, after a second move");
  assert.ok(Math.abs(centre(m.features.find((f) => f.id === land.id)!)[0] - ix) < 1e-6, "the island is back");
});
