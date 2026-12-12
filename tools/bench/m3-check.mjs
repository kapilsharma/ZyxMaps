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
  const noInput = await c.eval(`const i = window.__v.contentEl.querySelector('.zyx-maps-inspector input'); if (!i) return [window.__v.mapEl.innerText.slice(0, 300), window.__v.contentEl.innerHTML.slice(0, 800), document.querySelectorAll('.zyx-maps-inspector').length, window.__v === app.workspace.activeLeaf.view]; i.focus(); i.select(); return null;`);
  if (noInput) { console.log("inspector without input:", JSON.stringify(noInput)); throw new Error("no inspector input"); }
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

  // ---- slice 3.4: stamps and scatter
  const group = (id) => c.eval(`const f = window.__v.model.features.find(f => f.id === ${JSON.stringify(id)}); return f ? { points: f.points.length / 2, symbol: f.attrs.symbol, set: f.attrs.set ?? null } : null`);
  // a custom stamp set in the project: stamps/desert/dune.svg (D8)
  fs.mkdirSync(path.join(VAULT, "TestMaps/Intent/stamps/desert"), { recursive: true });
  fs.writeFileSync(path.join(VAULT, "TestMaps/Intent/stamps/desert/dune.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><path d="M2 19 Q14 2 24 10 Q30 14 38 19 Z" fill="#e6c98a" stroke="#8a6a3a" stroke-width="1.5"/></svg>`);
  await c.eval(`const v = window.__v; v.mapEditor.select(null); v.fit(); const a = v.model.features.find(f => f.id === 'aurelan'); const [x0, y0, x1, y1] = window.__box; const [sx, sy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.zoomAt(2.5, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`);
  await sleep(500);
  await key("s", "KeyS", 83);
  await c.eval(`const e = window.__v.mapEditor; e.stampSymbol = 'mountain'; e.stampSize = 28; e.scatter = false;`);
  // 17. a row of mountains: drag
  const [mx, my] = await landAt(0.3, 0.3);
  await mouse("mousePressed", mx, my, 1); for (let k = 1; k <= 12; k++) await mouse("mouseMoved", mx + k * 12, my + k * 4, 1); await mouse("mouseReleased", mx + 144, my + 48);
  const row = await waitSaved((t) => t.includes("stamp_1 is stamp(symbol=mountain, size="));
  step("Stamp: a drag places a row of mountains (stamp_1 in the stamps layer)", { row, ...(await group("stamp_1")), ...(await state()) });
  // 18. one click next to it joins the same group
  await sleep(300);
  await mouse("mousePressed", mx + 170, my + 40, 1); await mouse("mouseReleased", mx + 170, my + 40);
  await sleep(1500);
  step("Stamp: a click beside the row adds one symbol to the same group", { ...(await group("stamp_1")), ...(await state()) });
  // 19. scatter pines
  await c.eval(`const e = window.__v.mapEditor; e.stampSymbol = 'pine'; e.stampSize = 18; e.scatter = true; e.brushSize = 50;`);
  const [px2, py2] = await landAt(0.35, 0.6);
  await mouse("mousePressed", px2, py2, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", px2 + k * 10, py2 - k * 3, 1); await mouse("mouseReleased", px2 + 100, py2 - 30);
  const scattered = await waitSaved((t) => t.includes("stamp_2 is stamp(symbol=pine, size="));
  await sleep(500);
  const pinesBefore = (await group("stamp_2"))?.points;
  step("Stamp, Scatter: a drag spreads pines over the brush (stamp_2)", { scattered, ...(await group("stamp_2")), ...(await state()) });
  await shot("stamps.png");
  // 20. Alt-drag erases some of them
  await c.eval(`window.__v.mapEditor.brushSize = 25;`);
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: px2 + 40, y: py2 - 12, button: "left", buttons: 1, clickCount: 1, modifiers: 1 });
  for (let k = 1; k <= 4; k++) await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: px2 + 40 + k * 8, y: py2 - 12, button: "left", buttons: 1, modifiers: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: px2 + 72, y: py2 - 12, button: "left", buttons: 0, clickCount: 1, modifiers: 1 });
  await sleep(1500);
  step("Stamp, Alt-drag: erases the symbols under the brush", { before: pinesBefore, after: (await group("stamp_2"))?.points, ...(await state()) });
  // 21. a custom stamp from the project's stamps folder
  await c.eval(`const e = window.__v.mapEditor; e.stampSymbol = 'desert/dune'; e.stampSize = 30; e.scatter = false; e.setTool('stamp');`);
  const listed = await c.eval(`return [...window.__v.contentEl.querySelectorAll('.zyx-maps-tool-options option')].map(o => o.value).includes('desert/dune')`);
  const [dx2, dy2] = await c.eval(`const b = window.__v.mapEl.getBoundingClientRect(); return [b.left + b.width * 0.6, b.top + b.height * 0.5];`); // stamps go anywhere, land or sea
  await mouse("mousePressed", dx2, dy2, 1); await mouse("mouseReleased", dx2, dy2);
  const custom = await waitSaved((t) => t.includes("stamp_3 is stamp(set=desert, symbol=dune, size="));
  await sleep(1500);
  const loaded = await c.eval(`const t = window.__v.renderer.stampTextures.get('desert/dune'); return !!t && typeof t.then !== 'function' && t !== null`);
  step("Custom stamp: stamps/desert/dune.svg is listed, placed and drawn", { listed, custom, textureLoaded: loaded, ...(await state()) });
  await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.id === 'stamp_3'); const [sx, sy] = v.cam.toScreen(f.points[0], f.points[1]); v.cam.zoomAt(3, sx, sy); v.dirty = true;`); await sleep(400);
  await shot("stamp-custom.png");
  // 22. SVG export embeds the stamps
  await c.eval(`await window.__v.exportSvg();`); await sleep(500);
  const svgOut = fs.readFileSync(path.join(VAULT, MAP.replace(/\.zyxm$/, ".svg")), "utf8");
  step("SVG export: built-in symbols and the custom one are embedded", { mountain: svgOut.includes('id="zyx-stamp-mountain"'), pine: svgOut.includes('id="zyx-stamp-pine"'), dune: svgOut.includes('id="zyx-stamp-desert_dune"') && svgOut.includes("data:image/svg+xml"), uses: (svgOut.match(/<use /g) ?? []).length });

  // ---- slice 3.5: labels, regions and borders
  const typeIn = async (text) => { for (let i = 0; i < 20; i++) { if (await c.eval(`return document.activeElement?.classList.contains('zyx-maps-label-input') ?? false`)) break; await sleep(50); } await c.send("Input.insertText", { text }); await key("Enter", "Enter", 13); };
  await c.eval(`const v = window.__v; v.mapEditor.select(null); v.fit(); const [x0, y0, x1, y1] = window.__box; const [sx, sy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.zoomAt(2, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`);
  await sleep(400);
  await key("l", "KeyL", 76);
  // 23. a click and text: a label at a point
  const [lx, ly] = await c.eval(`const b = window.__v.mapEl.getBoundingClientRect(); return [b.left + b.width * 0.62, b.top + b.height * 0.45];`);
  await mouse("mousePressed", lx, ly, 1); await mouse("mouseReleased", lx, ly);
  await typeIn("The Shallows");
  const pointLabel = await waitSaved((t) => t.includes('label("The Shallows", x='));
  step("Label tool: a click and text place label(\"The Shallows\", x=…, y=…)", { pointLabel, selected: (await state()).selected, problems: (await state()).problems });
  // 24. a drag and text: a label along the curve
  const [cx, cy] = await landAt(0.15, 0.5);
  await mouse("mousePressed", cx, cy, 1); for (let k = 1; k <= 16; k++) await mouse("mouseMoved", cx + k * 14, cy - 50 * Math.sin((k / 16) * Math.PI), 1); await mouse("mouseReleased", cx + 224, cy);
  await typeIn("Silver Coast");
  const curveLabel = await waitSaved((t) => /label\("Silver Coast"\):\n {4}\d/.test(t));
  await sleep(600);
  const glyphs = await c.eval(`const cs = window.__v.renderer.curves; const c = cs.find(c => c.glyphs.length === 'Silver Coast'.length); return c ? { glyphs: c.glyphs.length, visible: c.glyphs.filter(g => g.visible).length, angles: c.glyphs.map(g => Math.round(g.rotation * 100) / 100) } : null`);
  step("Label tool: a drag and text place a label that follows the curve", { curveLabel, glyphs, ...(await state()) });
  await shot("label-curve.png");
  // 25. paint a region across Aurelan's coast: it keeps to the land
  await key("b", "KeyB", 66);
  await c.eval(`const e = window.__v.mapEditor; e.brushTarget = 'region'; e.brushSize = 45;`);
  const [rx, ry] = await landAt(0.2, 0.25);
  await mouse("mousePressed", rx, ry, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", rx + k * 12, ry + k * 10, 1); await mouse("mouseReleased", rx + 120, ry + 100);
  const region = await waitSaved((t) => t.includes("region_1 is region():"));
  await c.eval(`const v = window.__v; const t = performance.now(); while (!v.model.features.find(f => f.id === 'region_1')?.label && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 50));`);
  step("Brush, Region: region_1 in the political layer, named by generation", { region, name: await c.eval(`return window.__v.model.features.find(f => f.id === 'region_1')?.label`), ...(await state()) });
  // 26. a border
  await key("d", "KeyD", 68);
  const [ex, ey] = await landAt(0.3, 0.45);
  await mouse("mousePressed", ex, ey, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", ex + k * 8, ey + k * 12, 1); await mouse("mouseReleased", ex + 80, ey + 120);
  const border = await waitSaved((t) => t.includes("border_1 is border(kind=national):"));
  step("Border tool: a drag draws border_1 (national) in the political layer", { border, ...(await state()) });
  await shot("regions.png");

  // ---- slice 3.6: acceptance on Thettana. Edit with the tools, change the intent, then the seed:
  // every edit is still in the file and on the map, or reported as an orphan, never lost silently.
  const TH = "TestMaps/Handmade/thettana.zyxm";
  const thText = () => fs.readFileSync(path.join(VAULT, TH), "utf8");
  const waitFile = async (pred) => { for (let i = 0; i < 80; i++) { if (pred(thText())) return true; await sleep(100); } return false; };
  await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(TH)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20));`);
  await sleep(500);
  const waitGen = () => c.eval(`const v = window.__v; const t = performance.now(); await new Promise(r => setTimeout(r, 300)); while (v.progressEl?.style.display !== 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 50)); return v.genInfo.source;`);
  // rename a generated village and delete a generated river in the inspector way: select + text edits from the engine
  const village = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.section === 'generated' && f.type === 'settlement' && f.attrs.kind === 'village'); v.mapEditor.select(f); return f.id;`);
  await c.eval(`const i = window.__v.contentEl.querySelector('.zyx-maps-inspector input'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Thornwick" }); await key("Enter", "Enter", 13);
  const gRiver = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.section === 'generated' && f.type === 'river'); v.mapEditor.select(f); v.mapEl.focus(); return f.id;`);
  await key("Delete", "Delete", 46);
  // a stamp group and a label, placed with the tools
  await c.eval(`const v = window.__v; v.mapEditor.select(null); const a = v.model.features.find(f => f.id === 'aurelan'); const [sx, sy] = v.cam.toScreen(1400, 400); v.cam.zoomAt(2, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`); await sleep(300);
  await key("s", "KeyS", 83); await c.eval(`const e = window.__v.mapEditor; e.stampSymbol = 'snowy-mountain'; e.stampSize = 26; e.scatter = false;`);
  const [tx, ty] = await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(1400, 400); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
  await mouse("mousePressed", tx, ty, 1); for (let k = 1; k <= 8; k++) await mouse("mouseMoved", tx + k * 10, ty + k * 2, 1); await mouse("mouseReleased", tx + 80, ty + 16);
  await key("l", "KeyL", 76); await mouse("mousePressed", tx, ty + 120, 1); await mouse("mouseReleased", tx, ty + 120); await typeIn("Frostmarch");
  const edited = await waitFile((t) => t.includes('name="Thornwick"') && t.includes(`delete ${gRiver}(at=`) && t.includes("stamp(symbol=snowy-mountain") && t.includes('label("Frostmarch"'));
  await key("v", "KeyV", 86);
  const onMap = () => c.eval(`const v = window.__v, fs = v.model.features; const lines = v.data.split('\\n'); return { renamed: fs.some(f => f.label === 'Thornwick'), stamps: fs.some(f => f.type === 'stamp'), label: fs.some(f => f.label === 'Frostmarch'), orphans: v.problems.filter(p => p.code === 'ZYXM033').map(p => lines[p.line - 1].trim()), errors: v.problems.filter(p => p.severity === 'error').length };`);
  step("Thettana: rename a village, delete a river, place stamps and a label", { edited, village, river: gRiver, ...(await onMap()) });
  // change an intent line in the text, as an author would; the map generates again
  await c.eval(`const v = window.__v; v.setViewData(v.data.replace('"Cold, empty tundra in the far south."', '"Wet, windy moorland in the far south."'), false); v.requestSave();`);
  step("Thettana: an intent line changed, regenerated", { source: await waitGen(), ...(await onMap()) });
  await shot("acceptance-intent.png");
  // a new seed: everything generated changes; edits stay, or are listed as orphans
  await c.eval(`window.__v.newSeed();`);
  const afterSeed = { source: await waitGen(), ...(await onMap()) };
  const seedText = thText();
  step("Thettana: a new seed, regenerated", { ...afterSeed, overridesStillInFile: ['name="Thornwick"', `delete ${gRiver}(at=`].every((s) => seedText.includes(s)), stampsAndLabelInFile: seedText.includes("stamp(symbol=snowy-mountain") && seedText.includes('label("Frostmarch"') });
  await shot("acceptance-seed.png");
  // orphans (ADR 0006, decision 4): one written by hand, re-attached by clicking a village; another removed
  const clickEl = async (js) => { const [x, y] = await c.eval(`const el = ${js}; const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`); await mouse("mousePressed", x, y, 1); await mouse("mouseReleased", x, y); };
  await c.eval(`const v = window.__v; v.fit(); v.setViewData(v.data.trimEnd() + '\\n  edit generated.settlement.990(at="5,5", name="Nowhere")\\n  delete generated.river.991(at="6,6")\\n', false); v.requestSave();`);
  await waitGen(); await sleep(300);
  const orphanRow = (code) => `[...window.__v.contentEl.querySelectorAll('.zyx-maps-problem')].find(r => r.textContent.includes('ZYXM033') && window.__v.data.split('\\n')[+r.querySelector('.zyx-maps-problem-pos').textContent.split(':')[0] - 1].includes(${JSON.stringify(code)}))`;
  const orphansBefore = (await onMap()).orphans;
  await clickEl(`${orphanRow("settlement.990")}.querySelector('button')`);
  const [vx, vy, vid] = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.section === 'generated' && f.type === 'settlement' && f.attrs.kind === 'town'); const [sx, sy] = v.cam.toScreen(f.points[0], f.points[1]); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy, f.id];`);
  await mouse("mousePressed", vx, vy, 1); await mouse("mouseReleased", vx, vy);
  const reattached = await waitFile((t) => t.includes(`edit ${vid}(at=`) && t.includes('name="Nowhere"') && !t.includes("settlement.990"));
  await waitGen();
  step("Orphan re-attached: Re-attach in the problems list, then a click on a town", { orphansBefore, reattached, town: vid, named: await c.eval(`return window.__v.model.features.find(f => f.id === ${JSON.stringify(vid)})?.label`), ...(await onMap()) });
  await clickEl(`${orphanRow("river.991")}.querySelectorAll('button')[1]`);
  const removed = await waitFile((t) => !t.includes("river.991"));
  step("Orphan removed: Remove in the problems list", { removed, ...(await onMap()) });
  // keep a generated village as hand-drawn from the inspector
  const kv = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.section === 'generated' && f.type === 'settlement' && f.attrs.kind === 'village' && f.label); v.mapEditor.select(f); return { id: f.id, name: f.label };`);
  await clickEl(`[...window.__v.contentEl.querySelectorAll('.zyx-maps-inspector button')].find(b => b.textContent === 'Keep as hand-drawn')`);
  const kept = await waitFile((t) => new RegExp(`\\n  settlement_\\d+ is settlement\\(name="${kv.name}"`).test(t));
  await waitGen();
  step("Keep as hand-drawn: a generated village becomes the author's own", { ...kv, kept, selected: (await state()).selected, sameNameOnMap: await c.eval(`return window.__v.model.features.filter(f => f.label === ${JSON.stringify(kv.name)}).map(f => f.section)`), ...(await onMap()) });

  // ---- Zoey Nyxx's city (both test maps every milestone): a district, a street and a wall
  const CITY = "TestMaps/Handmade/cities/zyx.zyxm";
  const cityText = () => fs.readFileSync(path.join(VAULT, CITY), "utf8");
  const waitCity = async (pred) => { for (let i = 0; i < 80; i++) { if (pred(cityText())) return true; await sleep(100); } return false; };
  await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(CITY)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit(); window.__v.mapEditor.setTool('select'); window.__v.mapEditor.roadKind = 'street'; window.__v.mapEl.focus();`);
  await sleep(600);
  const at = (x, y) => c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${x}, ${y}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
  const tools = await c.eval(`return [...window.__v.contentEl.querySelectorAll('.zyx-maps-toolbar button')].map(b => b.getAttribute('aria-label'))`);
  await key("b", "KeyB", 66); await c.eval(`const e = window.__v.mapEditor; e.brushTarget = 'district'; e.brushSize = 30;`);
  let [p0, q0] = await at(600, 1200); let [p1, q1] = await at(800, 1250);
  await mouse("mousePressed", p0, q0, 1); for (let k = 1; k <= 8; k++) await mouse("mouseMoved", p0 + ((p1 - p0) * k) / 8, q0 + ((q1 - q0) * k) / 8, 1); await mouse("mouseReleased", p1, q1);
  const district = await waitCity((t) => t.includes("district_1 is district():") || t.includes("edit generated.district."));
  await key("o", "KeyO", 79);
  const kinds = await c.eval(`return [...window.__v.contentEl.querySelectorAll('.zyx-maps-tool-options option')].map(o => o.value)`);
  [p0, q0] = await at(700, 300); [p1, q1] = await at(1100, 340);
  await mouse("mousePressed", p0, q0, 1); for (let k = 1; k <= 8; k++) await mouse("mouseMoved", p0 + ((p1 - p0) * k) / 8, q0 + ((q1 - q0) * k) / 8 + 6 * Math.sin(k), 1); await mouse("mouseReleased", p1, q1);
  const street = await waitCity((t) => t.includes("is road(kind=street):"));
  await key("d", "KeyD", 68);
  [p0, q0] = await at(650, 60); [p1, q1] = await at(1260, 560);
  await mouse("mousePressed", p0, q0, 1); for (let k = 1; k <= 8; k++) await mouse("mouseMoved", p0 + ((p1 - p0) * k) / 8, q0 + ((q1 - q0) * k) / 8, 1); await mouse("mouseReleased", p1, q1);
  const wall = await waitCity((t) => /\n {2}wall_\d+ is wall\(\):/.test(t));
  await sleep(500);
  const linesOf = (t) => t.replace(/\r\n/g, "\n").split("\n");
  const cityOrig = linesOf(fs.readFileSync(path.resolve(import.meta.dirname, "../../ZyxMapsDocs", CITY), "utf8"));
  step("Zoey Nyxx's city: street and wall tools, a district painted, a street and a wall drawn", { tools, streetKinds: kinds, district, street, wall, newLines: linesOf(cityText()).filter((l) => !cityOrig.includes(l) && !/^\s+[\d.,\s-]+$/.test(l)), problems: await c.eval(`return window.__v.problems.filter(p => p.severity === 'error').map(p => p.code)`) });
  await shot("city.png");
} finally {
  fs.writeFileSync(path.join(OUT, "m3-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
