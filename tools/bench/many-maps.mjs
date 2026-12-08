// Stress check: a world with 120 child city maps (owner's requirement: 100+ child maps must never freeze).
// Writes the children into a throwaway copy of the test vault, then in a sandboxed Obsidian: opens the
// world, shows the Ctrl outlines, and wheels into and out of several children, recording every frame.
// Writes ZyxMapsDocs/milestones/m6-data/many-maps.json. Usage: npm run build && node tools/bench/many-maps.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m6-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TH = "TestMaps/Thettana/thettana.zyxm";
const N_X = 12, N_Y = 10; // 120 children in a grid over the world
const report = { steps: [] };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
await killSandbox();
const c = await launch();
try {
  await c.enablePlugin(); await sleep(1500);
  // ---- 120 city maps under Thettana, and their submap lines
  const areas = [];
  for (let j = 0; j < N_Y; j++) for (let i = 0; i < N_X; i++) areas.push([140 + i * 320, 120 + j * 185, 64, 40]);
  // created through the vault, as the sub-map tool does (files written from outside all at once are not
  // all picked up by Obsidian's file watcher)
  const t0 = Date.now(); const lines = []; const files = [];
  areas.forEach((a, k) => {
    const name = `stress-${k + 1}`;
    files.push([`TestMaps/Thettana/cities/${name}.zyxm`, `---
zyxm: 0.1
name: Stress ${k + 1}
level: city
seed: ${k + 1}
size: 2560 x 1600
parent: [[thettana]]
area: "${a.join(" ")}"
---

districts is layer():
  generate district(count=4)

streets is layer():
  wall is wall(gates=3)
  generate road(kind=street, count=30)
`]);
    lines.push(`submap(map=[[cities/${name}]], area="${a.join(" ")}", level=city)`);
  });
  await c.eval(`for (const [p, t] of ${JSON.stringify(files)}) await app.vault.create(p, t); const w = app.vault.getAbstractFileByPath(${JSON.stringify(TH)}); await app.vault.process(w, (t) => t + ${JSON.stringify("\n" + lines.join("\n") + "\n")});`);
  const indexed = await c.eval(`return app.vault.getFiles().filter(f => f.path.includes('/stress-')).length`);
  step("120 child maps created in the vault", { files: areas.length, seen: indexed, ms: Date.now() - t0 });

  // ---- open the world
  const tOpen = Date.now();
  await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(TH)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo?.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit(); window.__v.mapEl.focus();`);
  await sleep(1500);
  step("Thettana opens with 121 submap lines", { ms: Date.now() - tOpen, submaps: await c.eval(`return window.__v.model.submaps.length`), problems: await c.eval(`return window.__v.problems.map(p => p.code).filter(c => c !== 'ZYXM036').slice(0, 5)`) });

  // frames from here on
  await c.eval(`window.__frames = []; let last = performance.now(); const tick = (t) => { const v = window.__v; window.__frames.push({ dt: t - last, file: v.file?.path }); last = t; if (window.__frames.length < 30000) requestAnimationFrame(tick); }; requestAnimationFrame(tick);`);
  const heap0 = await c.eval(`return Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6)`);

  // ---- Ctrl: every child's outline
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17, modifiers: 2 }); await sleep(800);
  const outlines = await c.eval(`return document.querySelectorAll('.zyx-maps-submap-outline').length`);
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17 }); await sleep(300);
  step("Ctrl shows the outlines of every child", { outlines });

  // ---- wheel into six children in turn, and back out to the world each time
  const visits = [];
  for (const k of [0, 17, 45, 66, 90, 119]) {
    await c.eval(`window.__v.fit()`); await sleep(400);
    const a = areas[k];
    const [x, y] = await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${a[0] + a[2] / 2}, ${a[1] + a[3] / 2}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (let n = 0; n < 45; n++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: -100 }); await sleep(30); }
    await sleep(1500);
    const inside = await c.eval(`return window.__v.file?.path`);
    for (let n = 0; n < 45; n++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 100 }); await sleep(30); }
    await sleep(1500);
    visits.push({ child: k + 1, inside, back: await c.eval(`return window.__v.file?.path`) });
  }
  const fr = await c.eval(`window.__frames.push = () => 0; return window.__frames`);
  const d = fr.slice(2).map((f) => f.dt).sort((p, q) => p - q); const q = (p) => Math.round(d[Math.min(d.length - 1, Math.floor(p * d.length))] * 10) / 10;
  step("Into six children and back, with the wheel", {
    visits, frames: fr.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(d[d.length - 1] * 10) / 10,
    over33: d.filter((x) => x > 33.4).length, over100: d.filter((x) => x > 100).length,
    pool: await c.eval(`return window.__v.levels.pool?.size ?? null`), heapMB: { before: heap0, after: await c.eval(`return Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6)`) },
  });
  fs.writeFileSync(path.join(OUT, "many-maps-frames.json"), JSON.stringify(fr.map((f) => ({ ...f, dt: Math.round(f.dt * 10) / 10 }))));
} finally {
  fs.writeFileSync(path.join(OUT, "many-maps.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
