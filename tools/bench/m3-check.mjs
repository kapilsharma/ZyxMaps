// M3 check in a sandboxed Obsidian: real mouse and keyboard events (DevTools Input domain) select,
// drag, rename, delete and undo on the intent world. Writes ZyxMapsDocs/milestones/m3-data/.
// Usage: npm run build && node tools/bench/m3-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m3-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAP = "TestMaps/Intent/intent-world.zyxm";
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const mouse = (type, x, y, buttons = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
const key = (k, code, vk, modifiers = 0) => c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }).then(() => c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }));
const fileText = () => fs.readFileSync(path.join(VAULT, MAP), "utf8");
const waitSaved = async (pred) => { for (let i = 0; i < 60; i++) { if (pred(fileText())) return true; await sleep(100); } return false; };
const state = () => c.eval(`const v = window.__v; return { selected: v.mapEditor.selected, panel: v.contentEl.querySelector('.zyx-maps-inspector')?.style.display !== 'none', problems: v.problems.map(p => p.code), source: v.genInfo.source }`);
// screen position (page coordinates) of a feature's anchor
const screenOf = (id) => c.eval(`const v = window.__v; const f = v.model.features.find(f => f.id === ${JSON.stringify(id)}); const p = f.kind === 'point' ? f.points : (() => { const n = f.points.length / 2, i = Math.floor(n / 2) * 2; return [f.points[i], f.points[i + 1]]; })(); const [sx, sy] = v.cam.toScreen(p[0], p[1]); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy, p[0], p[1]];`);
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
try {
  await c.enablePlugin();
  const original = fileText();
  await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(MAP)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20));`);
  // zoom in a little around a generated village so it is easy to hit
  const target = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.section === 'generated' && f.type === 'settlement' && f.attrs.kind === 'town'); const [sx, sy] = v.cam.toScreen(f.points[0], f.points[1]); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.invalidate?.(); v.dirty = true; return f.id;`);
  await sleep(600);
  // 1. click selects
  let [x, y] = await screenOf(target);
  await mouse("mousePressed", x, y, 1); await mouse("mouseReleased", x, y); await sleep(300);
  step("click selects a generated town", { target, ...(await state()) });
  await shot("select.png");
  // 2. drag moves: the file gets an override with at= and the new position, without regenerating
  await mouse("mousePressed", x, y, 1); for (let k = 1; k <= 8; k++) await mouse("mouseMoved", x + k * 6, y - k * 3, 1); await mouse("mouseReleased", x + 48, y - 24);
  const t0 = Date.now(); const saved = await waitSaved((t) => new RegExp(`edit ${target.replace(/\./g, "\\.")}\\(at="[^"]+", x=`).test(t));
  step("drag moves it (override with at=)", { saved, ms: Date.now() - t0, line: fileText().split("\n").find((l) => l.includes(`edit ${target}(`))?.trim(), ...(await state()) });
  // 3. rename in the inspector
  await c.eval(`const i = window.__v.contentEl.querySelector('.zyx-maps-inspector input'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Brightwater" }); await key("Enter", "Enter", 13);
  const renamed = await waitSaved((t) => t.includes('name="Brightwater"'));
  step("rename in the inspector", { renamed, line: fileText().split("\n").find((l) => l.includes(`edit ${target}(`))?.trim(), ...(await state()) });
  await shot("renamed.png");
  // 4. delete a generated river with the Delete key
  const river = await c.eval(`return window.__v.model.features.find(f => f.section === 'generated' && f.type === 'river').id`);
  await c.eval(`const v = window.__v; v.mapEditor.select(v.model.features.find(f => f.id === ${JSON.stringify(river)})); v.mapEl.focus();`);
  await key("Delete", "Delete", 46);
  const deleted = await waitSaved((t) => t.includes(`delete ${river}(at=`));
  step("Delete key removes a generated river (delete override)", { river, deleted, present: await c.eval(`return !!window.__v.model.features.find(f => f.id === ${JSON.stringify(river)})`), ...(await state()) });
  // 5. drag a settlement named in the file: its own line gets x= and y=
  await c.eval(`const v = window.__v; v.fit(); const f = v.model.features.find(f => f.id === 'harrow'); const [sx, sy] = v.cam.toScreen(f.points[0], f.points[1]); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`); await sleep(400);
  [x, y] = await screenOf("harrow");
  await mouse("mousePressed", x, y, 1); await mouse("mouseReleased", x, y); await sleep(200);
  await mouse("mousePressed", x, y, 1); for (let k = 1; k <= 6; k++) await mouse("mouseMoved", x - k * 5, y + k * 4, 1); await mouse("mouseReleased", x - 30, y + 24);
  const moved = await waitSaved((t) => /harrow is settlement\([^)]*x=/.test(t));
  step("drag moves Harrow in place (its own line)", { moved, line: fileText().split("\n").find((l) => l.includes("harrow is settlement"))?.trim(), ...(await state()) });
  await shot("moved-own.png");
  // 6. undo everything
  for (let k = 0; k < 4; k++) { await key("z", "KeyZ", 90, 2); await sleep(150); }
  const undone = await waitSaved((t) => t === original);
  step("Ctrl+Z four times restores the file", { undone, ...(await state()) });
  await key("y", "KeyY", 89, 2); const redone = await waitSaved((t) => t !== original);
  step("Ctrl+Y redoes", { redone });
} finally {
  fs.writeFileSync(path.join(OUT, "m3-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
