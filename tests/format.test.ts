// Test maps: copies of ZyxMapsDocs/TestMaps as committed. The vault copies are for trying the plugin and may be edited freely;
// after an intended change to a test map, copy it here too (tests/fixtures/TestMaps/...).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse } from "../src/engine/format/parser.ts";
import { serialize } from "../src/engine/format/serializer.ts";
import { check, formatProblems } from "../src/engine/format/validator.ts";
import type { Node, Stmt } from "../src/engine/format/ast.ts";

const EX = path.resolve(import.meta.dirname, "fixtures/TestMaps/Handmade");
const files = ["thettana.zyxm", "cities/zyx.zyxm"];

/** Lines changed between two texts (simple LCS diff): removed + added. */
export function diffCount(a: string, b: string) {
  const x = a.split("\n"), y = b.split("\n");
  const dp = Array.from({ length: x.length + 1 }, () => new Int32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const lcs = dp[0][0];
  return { removed: x.length - lcs, added: y.length - lcs };
}
function find(nodes: Node[], name: string): Stmt | undefined {
  for (const n of nodes) if (n.kind === "stmt") { if (n.name === name) return n; const r = find(n.children, name); if (r) return r; }
}

for (const f of files) {
  const text = fs.readFileSync(path.join(EX, f), "utf8").replace(/\r\n/g, "\n");
  test(`${f}: validates with no problems`, () => {
    const { problems } = check(text);
    assert.equal(formatProblems(f, problems), "");
  });
  test(`${f}: parse then serialize gives the same text`, () => {
    assert.equal(serialize(parse(text).doc), text);
  });
}

test("thettana: moving one settlement changes one line", () => {
  const text = fs.readFileSync(path.join(EX, "thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const { doc } = parse(text);
  const harrow = find(doc.body, "harrow")!;
  harrow.attrs.find((a) => a.key === "x")!.raw = "2310";
  const out = serialize(doc);
  assert.deepEqual(diffCount(text, out), { removed: 1, added: 1 });
});

test("thettana: moving one point of a hand-drawn coast changes one line", () => {
  const text = fs.readFileSync(path.join(EX, "thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const { doc } = parse(text);
  const cape = find(doc.body, "cape_vell")!;
  const line = cape.children[0] as Stmt; const tok = line.text!.split(" ")[1]; line.text = line.text!.replace(tok, "2440,545");
  assert.deepEqual(diffCount(text, serialize(doc)), { removed: 1, added: 1 });
});

test("adding a feature adds one line", () => {
  const text = fs.readFileSync(path.join(EX, "thettana.zyxm"), "utf8").replace(/\r\n/g, "\n");
  const { doc } = parse(text);
  const political = find(doc.body, "political")!;
  const copy = { ...find(doc.body, "harrow")!, name: "brask", attrs: [{ key: "kind", raw: "village", pos: { line: 0, col: 0 } }] };
  political.children.push(copy);
  assert.deepEqual(diffCount(text, serialize(doc)), { removed: 0, added: 1 });
});

test("untidy spacing is normalised, nothing else changes", () => {
  const messy = "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nland is layer( ):\n  a is landmass(size=small ,  region=north)\n  b is settlement(kind=town,x=10,y=20)\n";
  const out = serialize(parse(messy).doc);
  assert.equal(out, "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nland is layer():\n  a is landmass(size=small, region=north)\n  b is settlement(kind=town, x=10, y=20)\n");
  assert.equal(check(out).problems.length, 0);
});

test("attributes written one per line round-trip", () => {
  const t = "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\nzyx is settlement(\n  name=\"Zyx\"\n  kind=city\n  x=10\n  y=20\n)\n";
  assert.equal(serialize(parse(t).doc), t);
  assert.equal(check(t).problems.length, 0);
});

// The kind of mistakes an AI agent makes. Each must give a specific, fixable message.
export const BROKEN = `---
zyxm: 0.1
name: Broken
level: planet
seed: abc
size: 4096x2048
autor: me
---
intent:
  "A big continent."
  aurelan is landmass(size=huge)

terrain is layer():
  aurelan is landmas(size=huge)
  spine is mountain-range(on=aurelann, height=very-high)
  silverrun is river(from=spine, to=sea, colour=blue)
  zyx is settlement(name=Zyx, kind=city, x=5000)
  zyx is settlement(kind=town)
  cape is landmass():
    10,10 20,x 30,30
  label(x=10, y=10)
  generate settlement(count=many)
    submap(map=zoey-city, area="1 2 3")

overrides:
  edit nothing_here(name="X")
`;
test("broken file: every mistake is reported with a code and a fix", () => {
  const { problems } = check(BROKEN);
  const out = formatProblems("broken.zyxm", problems);
  
  const codes = problems.map((p) => p.code);
  for (const c of ["ZYXM003", "ZYXM004", "ZYXM027", "ZYXM020", "ZYXM025", "ZYXM022", "ZYXM021", "ZYXM024", "ZYXM026", "ZYXM023", "ZYXM031", "ZYXM011"]) assert.ok(codes.includes(c), `expected ${c} in\n${out}`);
  assert.match(out, /Did you mean `landmass`\?/);
  assert.match(out, /Did you mean `aurelan`\?/);
  assert.match(out, /Did you mean `color`\?/);
});

test("overrides of generated features: at= is checked and suggested", () => {
  const head = "---\nzyxm: 0.1\nname: T\nlevel: world\nseed: 1\nsize: 100 x 100\n---\ngenerated(seed=1):\n  g1 is river(name=\"A\")\n\noverrides:\n";
  assert.equal(check(head + "  edit generated.g1(at=\"10,20\", name=\"B\")\n").problems.length, 0);
  const missing = check(head + "  edit generated.g1(name=\"B\")\n").problems;
  assert.deepEqual(missing.map((p) => [p.code, p.severity]), [["ZYXM032", "warning"]]);
  const bad = check(head + "  delete generated.g1(at=\"ten\")\n").problems;
  assert.ok(bad.some((p) => p.code === "ZYXM022" && /at=/.test(p.message)));
});

test("map links are resolved inside the project", () => {
  const t = "---\nzyxm: 0.1\nname: C\nlevel: city\nseed: 1\nsize: 100 x 100\nparent: [[world]]\narea: \"0 0 10 10\"\n---\n";
  // no inherited(...) section yet: only the warning that says how to add it
  assert.deepEqual(check(t, { resolveMap: () => "ok" }).problems.map((p) => [p.code, p.severity]), [["ZYXM036", "warning"]]);
  assert.match(formatProblems("c", check(t, { resolveMap: () => "missing" }).problems), /ZYXM034.*no such map/);
  assert.match(formatProblems("c", check(t, { resolveMap: () => "ambiguous" }).problems), /ZYXM034.*more than one map/);
});
