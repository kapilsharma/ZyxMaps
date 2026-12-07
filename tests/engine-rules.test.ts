// ADR 0004: src/engine has no Obsidian, DOM or Pixi dependencies, and uses erasable TypeScript only.
// Pure libraries are allowed only when listed here, so each new engine dependency is a deliberate choice.
const ALLOWED = new Set(["delaunator", "polygon-clipping"]); // ISC, cell graph (ADR 0005); MIT, land brush (M3)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ENGINE = path.resolve(import.meta.dirname, "../src/engine");
const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith(".ts") ? [path.join(d, e.name)] : []);

test("engine imports only the engine, Node built-ins and allowed pure libraries", () => {
  const bad: string[] = [];
  for (const f of files(ENGINE)) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/from\s+"([^"]+)"/g)) if (!m[1].startsWith(".") && !m[1].startsWith("node:") && !ALLOWED.has(m[1])) bad.push(`${path.relative(ENGINE, f)} imports ${m[1]}`);
    if (/\b(document|window|HTMLElement)\./.test(src.replace(/\/\/.*$/gm, ""))) bad.push(`${path.relative(ENGINE, f)} uses the DOM`);
    if (/^\s*(export\s+)?(const\s+)?enum\s/m.test(src) || /^\s*namespace\s/m.test(src)) bad.push(`${path.relative(ENGINE, f)} uses non-erasable TypeScript`);
  }
  assert.deepEqual(bad, []);
});
