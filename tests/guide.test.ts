// The AI guide (A1) stays in step with the format: its complete examples are valid maps, and it names
// every feature type and problem code the validator knows.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { check, TYPES } from "../src/engine/format/validator.ts";

const guide = fs.readFileSync(path.resolve(import.meta.dirname, "../ZyxMapsDocs/zyxm-for-ai.md"), "utf8").replace(/\r\n/g, "\n");
const blocks = [...guide.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]);

test("guide: every complete example in it is a map without errors", () => {
  const maps = blocks.filter((b) => b.startsWith("---\nzyxm:"));
  assert.ok(maps.length >= 3, `${maps.length} complete examples`);
  for (const t of maps) {
    const errs = check(t).problems.filter((p) => p.severity === "error");
    assert.deepEqual(errs.map((p) => `${p.line}: ${p.code} ${p.message}`), [], t.slice(0, 120));
  }
});

test("guide: it documents every feature type and every problem code", () => {
  for (const t of Object.keys(TYPES)) assert.ok(guide.includes(`#### ${t}\n`), `type ${t}`);
  const src = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? src(path.join(d, e.name)) : e.name.endsWith(".ts") ? [path.join(d, e.name)] : []);
  const codes = new Set<string>(); for (const f of src(path.resolve(import.meta.dirname, "../src"))) for (const m of fs.readFileSync(f, "utf8").matchAll(/"(ZYXM0\d\d)"/g)) codes.add(m[1]);
  const table = guide.slice(guide.indexOf("## 12. Problems"));
  const covered = (c: string) => table.includes(c) || [...table.matchAll(/ZYXM0(\d\d)–0?(\d\d)/g)].some((r) => +c.slice(5) >= +r[1] && +c.slice(5) <= +r[2]);
  for (const c of codes) assert.ok(covered(c), `${c} is not in the guide's problem table`);
});
