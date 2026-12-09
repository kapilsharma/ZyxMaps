// Locked maps (ADR 0008): a snapshot of what was generated, read instead of the generator.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { check } from "../src/engine/format/validator.ts";
import { buildModel } from "../src/engine/model/map.ts";
import { generate, withGenerated } from "../src/engine/generate/pipeline.ts";
import { toResult } from "../src/engine/generate/result.ts";
import { lockProblems, lockedPath, readSnapshot, setLocked, setWorldLines, snapshotText } from "../src/engine/lock.ts";
import { deleteGenerated, upsertOverride } from "../src/engine/format/edit.ts";

const WORLD = `---
zyxm: 0.1
name: Lockland
level: world
seed: 4242
size: 1024 x 512
---

terrain is layer():
  home is landmass(name="Home", size=large)
  generate landmass(count=2, size=small)

political is layer():
  capital is settlement(name="Capital", kind=capital, on=home)
  generate settlement(count=12, kind=village)
`;
const model = (t: string) => buildModel(check(t).doc);

test("lock and unlock are one frontmatter line", () => {
  const locked = setLocked(WORLD, true);
  assert.match(locked, /size: 1024 x 512\ngeneration: locked\n---/);
  assert.equal(setLocked(locked, true), locked, "locking twice changes nothing");
  assert.equal(setLocked(locked, false), WORLD);
  assert.equal(model(locked).locked, true);
  assert.deepEqual(check(locked).problems, []);
  assert.ok(check(WORLD.replace("---\n\n", "generation: frozen\n---\n\n")).problems.some((p) => p.code === "ZYXM003"));
  assert.equal(lockedPath("Eldmoor/eldmoor.zyxm"), "Eldmoor/eldmoor.locked.json");
});

test("the snapshot gives the same map, whatever the generator version", () => {
  const m = model(WORLD); const res = toResult(generate(m));
  const text = snapshotText(res, m);
  const snap = readSnapshot(text.replace(`"version":"${res.version}"`, '"version":"zyx-gen 0.0.1"'))!;
  assert.ok(snap, "an old generator's snapshot is still read");
  const a = withGenerated(m, res), b = withGenerated(m, snap);
  assert.deepEqual(b.features.map((f) => [f.id, f.label, f.points.length]), a.features.map((f) => [f.id, f.label, f.points.length]));
  assert.equal(readSnapshot("{}"), null); assert.equal(readSnapshot("not json"), null);
});

test("a locked map warns only when its snapshot is missing: it is never generated again (ADR 0010)", () => {
  const locked = setLocked(WORLD, true); const m = model(locked);
  assert.deepEqual(lockProblems(model(WORLD), null, "x"), [], "an unlocked map has no lock problems");
  assert.deepEqual(lockProblems(m, null, "lockland.locked.json").map((p) => p.code), ["ZYXM039"]);
  const snap = readSnapshot(snapshotText(toResult(generate(m)), m))!;
  const more = locked.replace("generate settlement(count=12, kind=village)", 'generate settlement(count=40, kind=village)\n  port is settlement(name="Port", kind=port, on=home)');
  assert.deepEqual(lockProblems(model(more), snap, "x"), [], "nothing to warn about what was added after locking");
});

test("at lock, the world: section says what each random setting rolled; written values stay (ADR 0010)", () => {
  const resolved = { type: "archipelago", "culture-set": "european", states: "17", towns: "auto" };
  const plain = setWorldLines(WORLD, resolved);
  assert.ok(plain.includes("---\n\nworld:\n  type: archipelago\n  culture-set: european\n  states: 17\n  towns: auto\n\nterrain is layer"), plain);
  const asked = WORLD.replace("---\n\n", "---\n\nworld:\n  states: 9\n  type: random\n  later-key: 3\n\n");
  const out = setWorldLines(asked, resolved);
  assert.ok(out.includes("world:\n  type: archipelago\n  culture-set: european\n  states: 9\n  towns: auto\n  later-key: 3\n\nterrain"), out);
  assert.equal(setWorldLines(out, resolved), out, "locking twice changes nothing");
});

test("overrides on a locked map are written without at= (ADR 0010)", () => {
  const locked = setLocked(WORLD, true);
  const t = upsertOverride(locked, "generated.settlement.3", [10, 20], [["name", '"Saltby"']]);
  assert.ok(t.includes('edit generated.settlement.3(name="Saltby")'), t);
  assert.ok(deleteGenerated(locked, "generated.marker.2", [5, 5]).includes("delete generated.marker.2\n"));
  assert.ok(upsertOverride(WORLD, "generated.settlement.3", [10, 20], [["name", '"Saltby"']]).includes('at="10,20"'), "a map in step 1 still writes at=");
  assert.deepEqual(check(t).problems.filter((p) => p.code === "ZYXM032"), [], "no warning for a missing at= on a locked map");
});

test("zyxm check and render read the lock", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zyxm-lock-"));
  const file = path.join(dir, "lockland.zyxm"); fs.writeFileSync(file, setLocked(WORLD, true));
  const cli = path.resolve(import.meta.dirname, "../tools/zyxm.ts");
  const run = (...a: string[]) => { try { return execFileSync(process.execPath, [cli, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return String((e as { stderr: string }).stderr) + String((e as { stdout: string }).stdout); } };
  assert.match(run("check", file), /ZYXM039/);
  const m = model(WORLD); fs.writeFileSync(lockedPath(file), snapshotText(toResult(generate(m)), m));
  assert.doesNotMatch(run("check", file), /ZYXM039/);
  // a different seed in the text: the locked map still renders the snapshot's world
  fs.writeFileSync(file, setLocked(WORLD, true).replace("seed: 4242", "seed: 7"));
  run("render", file, "-o", path.join(dir, "a.svg"));
  fs.writeFileSync(file, WORLD); run("render", file, "-o", path.join(dir, "b.svg"));
  // the same features (relief is stored to 2 decimals, so its cells are compared by count)
  const features = (f: string) => { const t = fs.readFileSync(path.join(dir, f), "utf8"); return { ids: [...t.matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]).join(" "), cells: (t.match(/<polygon points=/g) ?? []).length }; };
  const [a, b] = [features("a.svg"), features("b.svg")];
  assert.ok(a.ids.length > 100 && a.ids === b.ids, "the same features as the snapshot's own seed"); assert.equal(a.cells, b.cells);
  fs.rmSync(dir, { recursive: true, force: true });
});
