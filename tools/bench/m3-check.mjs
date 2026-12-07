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

  // ---- slice 3.2: lines
  // zoom to Aurelan's middle (land), and find screen points on land around it
  await c.eval(`const v = window.__v; v.mapEditor.select(null); v.fit(); const a = v.model.features.find(f => f.id === 'aurelan'); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let i = 0; i < a.points.length; i += 2) { x0 = Math.min(x0, a.points[i]); x1 = Math.max(x1, a.points[i]); y0 = Math.min(y0, a.points[i + 1]); y1 = Math.max(y1, a.points[i + 1]); } window.__box = [x0, y0, x1, y1]; const [sx, sy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.zoomAt(2.5, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`);
  await sleep(500);
  // a screen point on land near a fraction (fx, fy) of Aurelan's box
  const landAt = (fx, fy) => c.eval(`const v = window.__v; const a = v.model.features.find(f => f.id === 'aurelan'); const [x0, y0, x1, y1] = window.__box; const inside = (x, y) => { let c = false; const p = a.points, n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { if ((p[i*2+1] > y) !== (p[j*2+1] > y) && x < (p[j*2] - p[i*2]) * (y - p[i*2+1]) / (p[j*2+1] - p[i*2+1]) + p[i*2]) c = !c; } return c; };
    let wx = x0 + (x1 - x0) * ${fx}, wy = y0 + (y1 - y0) * ${fy}; for (let k = 0; k < 200 && !inside(wx, wy); k++) { wx += (x1 - x0) * 0.01; } const [sx, sy] = v.cam.toScreen(wx, wy); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
  // 7. freehand river
  await key("r", "KeyR", 82);
  let [ax, ay] = await landAt(0.1, 0.4);
  await mouse("mousePressed", ax, ay, 1); for (let k = 1; k <= 20; k++) await mouse("mouseMoved", ax + k * 6, ay + k * 4 + 8 * Math.sin(k / 3), 1); await mouse("mouseReleased", ax + 120, ay + 80);
  const river1 = await waitSaved((t) => /\n  river_1 is river\(\):\n    /.test(t));
  step("River tool: a freehand stroke becomes river_1 in the water layer", { river1, points: (await c.eval(`return window.__v.model.features.find(f => f.id === 'river_1')?.points.length / 2`)), named: await c.eval(`return window.__v.model.features.find(f => f.id === 'river_1')?.label`), ...(await state()) });
  // 8. a path by clicks + Enter
  await key("o", "KeyO", 79);
  await c.eval(`const v = window.__v; v.mapEditor.roadKind = 'path';`);
  const [bx, by] = await landAt(0.2, 0.7);
  for (const [dx, dy] of [[0, 0], [60, -20], [130, 10]]) { await mouse("mousePressed", bx + dx, by + dy, 1); await mouse("mouseReleased", bx + dx, by + dy); await sleep(80); }
  await key("Enter", "Enter", 13);
  const road1 = await waitSaved((t) => /\n  road_1 is road\(kind=path\):\n    \S+ \S+ \S+\n/.test(t));
  step("Road tool: three clicks and Enter make road_1 (kind=path) in the roads layer", { road1, line: fileText().split("\n").find((l) => l.includes("road_1 is road"))?.trim(), ...(await state()) });
  await shot("lines.png");
  // 9. flow downhill from the highest ground
  await key("r", "KeyR", 82);
  await c.eval(`window.__v.mapEditor.flowDownhill = true;`);
  const [hx, hy] = await c.eval(`const v = window.__v; const t = v.model.terrain; let best = 0; for (let i = 0; i < t.height.length; i++) if (t.height[i] > t.height[best]) best = i; const x = t.polys[t.starts[best]], y = t.polys[t.starts[best] + 1]; v.fit(); const [sx, sy] = v.cam.toScreen(x, y); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
  await sleep(300);
  await mouse("mousePressed", hx, hy, 1); await mouse("mouseReleased", hx, hy);
  const river2 = await waitSaved((t) => /\n  river_2 is river\(\):\n    /.test(t));
  const endsInSea = await c.eval(`const v = window.__v; const r = v.model.features.find(f => f.id === 'river_2'); if (!r) return null; const x = r.points[r.points.length - 2], y = r.points[r.points.length - 1]; return !v.model.features.some(f => f.type === 'landmass' && f.kind === 'area' && (() => { let c = false; const p = f.points, n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { if ((p[i*2+1] > y) !== (p[j*2+1] > y) && x < (p[j*2] - p[i*2]) * (y - p[i*2+1]) / (p[j*2+1] - p[i*2+1]) + p[i*2]) c = !c; } return c; })());`);
  step("Flow downhill: one click makes river_2 that runs to the sea", { river2, points: await c.eval(`return window.__v.model.features.find(f => f.id === 'river_2')?.points.length / 2`), endsInSea, ...(await state()) });
  await shot("downhill.png");
  // 10. select river_1, zoom in, drag its second point; 11. Alt-click removes a point
  await key("v", "KeyV", 86);
  await c.eval(`const v = window.__v; const r = v.model.features.find(f => f.id === 'river_1'); v.mapEditor.select(r); const [sx, sy] = v.cam.toScreen(r.points[2], r.points[3]); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.mapEditor.zoomed(); v.dirty = true;`);
  await sleep(300);
  const before = fileText().split("\n").find((l, i, all) => all[i - 1]?.includes("river_1 is river"))?.trim();
  const [px, py] = await c.eval(`const v = window.__v; const r = v.model.features.find(f => f.id === 'river_1'); const [sx, sy] = v.cam.toScreen(r.points[2], r.points[3]); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
  await mouse("mousePressed", px, py, 1); for (let k = 1; k <= 5; k++) await mouse("mouseMoved", px + k * 6, py - k * 6, 1); await mouse("mouseReleased", px + 30, py - 30);
  const vertexMoved = await waitSaved((t) => t.split("\n").find((l, i, all) => all[i - 1]?.includes("river_1 is river"))?.trim() !== before);
  await sleep(500);
  const nBefore = await c.eval(`return window.__v.model.features.find(f => f.id === 'river_1').points.length / 2`);
  // Alt-click the point where it is now (read from the model, not assumed)
  const [qx, qy, handles, sel] = await c.eval(`const v = window.__v; const r = v.model.features.find(f => f.id === 'river_1'); const [sx, sy] = v.cam.toScreen(r.points[2], r.points[3]); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy, v.mapEditor.handlesFor(r), v.mapEditor.selected];`);
  report.altClick = { at: [qx, qy], expected: [px + 30, py - 30], handles, selected: sel };
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: qx, y: qy, button: "left", buttons: 1, clickCount: 1, modifiers: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: qx, y: qy, button: "left", buttons: 0, clickCount: 1, modifiers: 1 });
  await sleep(2500);
  const nAfter = await c.eval(`return window.__v.model.features.find(f => f.id === 'river_1').points.length / 2`);
  step("Drag a point of river_1, then Alt-click removes it", { vertexMoved, pointsBefore: nBefore, pointsAfter: nAfter, ...(await state()) });
  await shot("vertex.png");

  // ---- slice 3.3: the brush
  const inPoly = `const inPoly = (x, y, p) => { let c = false; const n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { if ((p[i*2+1] > y) !== (p[j*2+1] > y) && x < (p[j*2] - p[i*2]) * (y - p[i*2+1]) / (p[j*2+1] - p[i*2+1]) + p[i*2]) c = !c; } return c; };`;
  const genLand = () => c.eval(`return window.__v.model.features.filter(f => f.type === 'landmass' && f.section === 'generated').length`);
  // open sea far from any land: the grid point farthest from every landmass outline point
  await key("b", "KeyB", 66);
  const [sx0, sy0, scale] = await c.eval(`${inPoly} const v = window.__v; v.fit(); const m = v.model; const land = m.features.filter(f => f.type === 'landmass' && f.kind === 'area');
    let best = null, bd = -1; for (let gx = 0.1; gx < 0.9; gx += 0.04) for (let gy = 0.15; gy < 0.85; gy += 0.04) { const x = gx * m.width, y = gy * m.height; if (land.some(f => inPoly(x, y, f.points))) continue; let d = Infinity; for (const f of land) for (let i = 0; i < f.points.length; i += 8) d = Math.min(d, Math.hypot(f.points[i] - x, f.points[i+1] - y)); if (d > bd) { bd = d; best = [x, y]; } }
    const [sx, sy] = v.cam.toScreen(best[0], best[1]); v.cam.zoomAt(2, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true; const b = v.mapEl.getBoundingClientRect(); const [qx, qy] = v.cam.toScreen(best[0], best[1]); return [b.left + qx, b.top + qy, v.cam.scale];`);
  await sleep(400);
  const genBefore = await genLand();
  await c.eval(`window.__v.mapEditor.brushSize = 30; window.__v.mapEditor.brushTarget = 'land';`);
  // 12. paint an island in open sea
  await mouse("mouseMoved", sx0 - 60, sy0);
  await mouse("mousePressed", sx0 - 60, sy0, 1); for (let k = 1; k <= 12; k++) await mouse("mouseMoved", sx0 - 60 + k * 10, sy0 + 15 * Math.sin(k / 2), 1);
  await shot("brush-stroke.png");
  await mouse("mouseReleased", sx0 + 60, sy0);
  const island = await waitSaved((t) => t.includes("\n  landmass_1 is landmass():\n    "));
  await c.eval(`const v = window.__v; const t = performance.now(); while (!v.model.features.find(f => f.id === 'landmass_1')?.label && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 50));`); await sleep(300);
  step("Brush, Land: a stroke in open sea makes landmass_1; the generated world stays", { island, points: await c.eval(`return window.__v.model.features.find(f => f.id === 'landmass_1')?.points.length / 2`), named: await c.eval(`return window.__v.model.features.find(f => f.id === 'landmass_1')?.label`), generatedLandBefore: genBefore, generatedLandAfter: await genLand(), ...(await state()) });
  await shot("brush-island.png");
  // 13. Alt-paint water in its middle: a lake
  await c.eval(`window.__v.mapEditor.brushSize = 10;`);
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: sx0, y: sy0, button: "left", buttons: 1, clickCount: 1, modifiers: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sx0, y: sy0, button: "left", buttons: 0, clickCount: 1, modifiers: 1 });
  const lake = await waitSaved((t) => t.includes("\n  lake_1 is sea(kind=lake):\n    "));
  step("Alt + brush: water inside the island makes lake_1", { lake, ...(await state()) });
  // 14. erase part of a generated landmass with Water: an override with points
  const [gx, gy, gid] = await c.eval(`const v = window.__v; const f = v.model.features.filter(f => f.type === 'landmass' && f.section === 'generated').sort((a, b) => b.points.length - a.points.length)[0]; const i = Math.floor(f.points.length / 4) * 2; const [sx, sy] = v.cam.toScreen(f.points[i], f.points[i+1]); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true; const [qx, qy] = v.cam.toScreen(f.points[i], f.points[i+1]); const b = v.mapEl.getBoundingClientRect(); return [b.left + qx, b.top + qy, f.id];`);
  await sleep(400);
  await c.eval(`window.__v.mapEditor.brushTarget = 'water'; window.__v.mapEditor.brushSize = 25;`);
  await mouse("mousePressed", gx - 20, gy, 1); for (let k = 1; k <= 6; k++) await mouse("mouseMoved", gx - 20 + k * 7, gy + k * 3, 1); await mouse("mouseReleased", gx + 22, gy + 18);
  const override = await waitSaved((t) => t.includes(`edit ${gid}(at="`));
  step("Brush, Water on a generated coast: an override with new points", { gid, override, ...(await state()) });
  await shot("brush-coast.png");
  // 15. forest
  await c.eval(`window.__v.mapEditor.brushTarget = 'forest'; window.__v.mapEditor.brushSize = 20;`);
  // from the edge of a generated forest outwards: the forest grows (an override with its new outline)
  const [fx, fy, fid] = await c.eval(`const v = window.__v; v.fit(); const f = v.model.features.filter(f => f.type === 'forest' && f.section === 'generated').sort((a, b) => b.points.length - a.points.length)[0]; const i = Math.floor(f.points.length / 4) * 2; const [sx, sy] = v.cam.toScreen(f.points[i], f.points[i+1]); v.cam.zoomAt(3, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true; const [qx, qy] = v.cam.toScreen(f.points[i], f.points[i+1]); const b = v.mapEl.getBoundingClientRect(); return [b.left + qx, b.top + qy, f.id];`);
  await sleep(400);
  await mouse("mousePressed", fx, fy, 1); for (let k = 1; k <= 6; k++) await mouse("mouseMoved", fx + k * 5, fy + k * 2, 1); await mouse("mouseReleased", fx + 30, fy + 12);
  const forest = await waitSaved((t) => t.includes(`edit ${fid}(at="`));
  step("Brush, Forest: a stroke from a generated forest's edge grows it (override)", { fid, forest, ...(await state()) });
  await shot("brush-forest.png");
  // 16. one undo per stroke
  const nowText = fileText(); await key("z", "KeyZ", 90, 2);
  const undoOne = await waitSaved((t) => t !== nowText);
  step("Ctrl+Z undoes one stroke", { undoOne, lake1Still: fileText().includes("lake_1 is sea") });
} finally {
  fs.writeFileSync(path.join(OUT, "m3-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
