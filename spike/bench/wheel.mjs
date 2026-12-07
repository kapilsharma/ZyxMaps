// Real input: dispatch mouse-wheel and ctrl+wheel (how Chromium delivers trackpad pinch) and check
// that the world point under the cursor stays put.
import { launch, killSandbox } from "./obsidian.mjs";
await killSandbox();
const c = await launch(); await c.enablePlugin();
await c.eval("window.__v = await zyxSpike.open('pixi', true)");
await c.eval("window.__w = []; window.addEventListener('wheel', e => window.__w.push([e.clientX, e.clientY]), { capture: true })");
const box = await c.eval("const b = window.__v.host.getBoundingClientRect(); return [b.left, b.top]");
const res = [];
for (const [label, mods, deltaY, n] of [["wheel in", 0, -100, 6], ["wheel out", 0, 100, 3], ["pinch in", 2, -8, 40], ["pinch out", 2, 8, 20]]) {
  const x = box[0] + 700, y = box[1] + 380;
  const before0 = 0; const before = await c.eval(`const v = window.__v; return [v.cam.toWorld(${x - box[0]}, ${y - box[1]}), v.cam.scale / v.s0]`);
  for (let i = 0; i < n; i++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY, modifiers: mods }); await new Promise((r) => setTimeout(r, 16)); }
  await new Promise((r) => setTimeout(r, 800)); // let the smooth zoom settle
  const ev = await c.eval("return window.__w.at(-1)");
  const after = await c.eval(`const v = window.__v; return [v.cam.toWorld(${x - box[0]}, ${y - box[1]}), v.cam.scale / v.s0]`);
  const drift = Math.hypot(after[0][0] - before[0][0], after[0][1] - before[0][1]) * (await c.eval("return window.__v.cam.scale"));
  res.push({ label, zoomBefore: +before[1].toFixed(3), zoomAfter: +after[1].toFixed(3), cursorDriftPx: +drift.toFixed(4), sentXY: [x, y], eventXY: ev });
}
console.log(JSON.stringify(res, null, 1));
c.close(); c.proc.kill(); await killSandbox();
