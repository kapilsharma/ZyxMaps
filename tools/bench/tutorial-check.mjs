// The tutorial, walked through in a sandboxed Obsidian (ZyxMapsDocs/tutorial/HOME.md): a new project from
// the command (a random world), its world type set in the generation panel, describing land of its own, the
// "Use a random world instead" button and Ctrl+Z, an intent-only change (the notice), a new seed, locking, renaming a
// generated place on the locked map, painting land, moving an island with what is on it, a city sub-map,
// an edit from outside (as an AI agent makes it), a mistake in the text, a locked world staying locked, and the export dialog.
// Checks each step does what the tutorial says, and writes its screenshots to ZyxMapsDocs/tutorial/images/.
// Usage: npm run build && node tools/bench/tutorial-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const IMG = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/tutorial/images");
fs.mkdirSync(IMG, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(IMG, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const mouse = (type, x, y, buttons = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
const key = (k, code, vk, modifiers = 0) => c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }).then(() => c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }));
const read = (p) => { try { return fs.readFileSync(path.join(VAULT, p), "utf8"); } catch { return null; } };
const write = (p, t) => fs.writeFileSync(path.join(VAULT, p), t);
const waitFor = async (pred, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await pred()) return true; await sleep(150); } return false; };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const state = () => c.eval(`const v = window.__v; const m = v.model; return { file: v.file?.path, seed: m?.seed, generated: m?.features.filter(f => f.section === 'generated').length, land: m?.features.filter(f => f.type === 'landmass').length, problems: v.problems.map(p => p.code + ' ' + p.message.slice(0, 60)) }`);
const screen = (x, y) => c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${x}, ${y}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
const drag = async (ax, ay, bx, by, n = 12) => { await mouse("mousePressed", ax, ay, 1); for (let k = 1; k <= n; k++) await mouse("mouseMoved", ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, 1); await mouse("mouseReleased", bx, by); };
const DIR = "Eldmoor", MAP = "Eldmoor/eldmoor.zyxm";
try {
  await c.enablePlugin(); await sleep(1500);

  // ---- 1. a new project
  await c.eval(`app.commands.executeCommandById('zyx-maps:new-project')`);
  await waitFor(() => c.eval(`return !!document.querySelector('.modal input[type=text]')`), 4000);
  await shot("01-new-project-dialog.png");
  await c.send("Input.insertText", { text: DIR });
  // the seed field: a fixed seed makes the tutorial's world, and its screenshots, the same on every run
  const seedField = await c.eval(`const i = document.querySelector('.modal input.zyx-maps-seed'); if (!i) return false; i.focus(); return true`);
  await c.send("Input.insertText", { text: "48213" }); await key("Enter", "Enter", 13);
  await waitFor(() => read(MAP) !== null);
  await waitFor(() => c.eval(`const v = app.workspace.activeLeaf?.view; if (v?.getViewType?.() !== 'zyx-maps-map') return false; window.__v = v; return v.genInfo?.source !== 'none'`), 30000); await sleep(1200);
  const realms = () => c.eval(`return { states: window.__v.model.features.filter(f => f.type === 'state').length, ticks: [...document.querySelectorAll('.zyx-maps-genticks label')].map(l => l.textContent.trim()) }`);
  const r0 = await realms();
  step("New map project 'Eldmoor' with seed 48213: a folder, a project file and a random world, with states", { seedField, seedUsed: /^seed: 48213$/m.test(read(MAP) ?? ""), files: await c.eval(`return app.vault.getFiles().filter(f => f.path.startsWith('${DIR}/')).map(f => f.path)`), ...(await state()), randomWorld: /^world:/m.test(read(MAP) ?? "") && !/landmass/.test(read(MAP) ?? ""), statesDrawn: r0.states > 0, allTicks: r0.ticks.length === 10, ticks: r0.ticks.join(", "), sub: await c.eval(`return document.querySelector('.zyx-maps-gensub')?.textContent`) });
  await shot("02-new-world.png");

  // ---- 1b. the world type, set in the generation panel: one line in world:, and generated again
  const lands0 = (await state()).generated;
  await c.eval(`const s = [...document.querySelectorAll('.zyx-maps-genrow')].find(r => r.querySelector('label')?.textContent === 'World type')?.querySelector('select'); s.value = 'pangea'; s.dispatchEvent(new Event('change'));`);
  const typeLine = await waitFor(() => /^  type: pangea$/m.test(read(MAP) ?? ""), 8000);
  await waitFor(async () => (await c.eval(`return document.querySelector('.zyx-maps-gensub')?.textContent ?? ''`)).includes("Pangea"), 20000); await sleep(1500);
  step("Pick the world type in the panel: a type line under world:, and a new kind of world", { typeLine, sub: await c.eval(`return document.querySelector('.zyx-maps-gensub')?.textContent`), before: lands0, ...(await state()) });
  await shot("02b-world-type.png");

  // ---- 2. the text
  await c.eval(`window.__v.setMode('source')`); await sleep(800);
  await shot("03-the-text.png");
  await c.eval(`window.__v.setMode('map')`); await sleep(400);

  // ---- 3. land of your own: the intent and the land in the text, in place of the world: section (as typed in source mode)
  const before = (await state()).generated;
  const OWN = [
    'intent:', '  "Two continents, east and west, divided by a narrow sea."', '  "The western land is cold and mountainous; the eastern one green and warm."', '',
    'terrain is layer():', '  heartland is landmass(name="Eldmoor", size=large, region=west)', '  varra is landmass(name="Varra", size=large, region=east)',
    '  peaks is mountain-range(name="The Grey Teeth", on=heartland, height=high)', '  generate landmass(count=2, size=small)', '  generate forest(count=10)', '',
    'water is layer():', '  generate river(count=30)', '',
    'political is layer():', '  capital is settlement(name="Capital", kind=capital, on=heartland)', '  generate settlement(count=30, kind=village)', ''].join("\n");
  const cur = read(MAP); const text = cur.slice(0, cur.indexOf("intent:")) + OWN;
  await c.eval(`const v = window.__v; v.setMode('source'); const e = v.editor; e.dispatch({ changes: { from: 0, to: e.state.doc.length, insert: ${JSON.stringify(text)} } });`);
  await sleep(600); await c.eval(`window.__v.setMode('map')`);
  await waitFor(async () => (await state()).land >= 4, 20000); await sleep(1500);
  step("Land of your own: two continents, a range; saved and generated again", { before, ...(await state()), saved: await waitFor(() => (read(MAP) ?? "").includes("Varra"), 8000), ownTicks: (await realms()).ticks.join(", "), note: await c.eval(`return !!document.querySelector('.zyx-maps-gennote')`) });
  await shot("04-described.png");

  // ---- 3a. "Use a random world instead", then Ctrl+Z back to the land of your own
  const ownText = read(MAP);
  await c.eval(`[...document.querySelectorAll('.zyx-maps-genbtn')].find(b => b.textContent.includes('random world'))?.click()`);
  const toRandom = await waitFor(() => !/landmass/.test(read(MAP) ?? "") && /Two continents/.test(read(MAP) ?? ""), 8000);
  await waitFor(async () => (await realms()).states > 0, 20000);
  const randomStates = (await realms()).states;
  await c.eval(`window.__v.mapEditor.undo()`);
  const undone = await waitFor(() => read(MAP) === ownText, 8000);
  await waitFor(async () => (await state()).land >= 4, 20000); await sleep(1500);
  step("Use a random world instead: the land lines go (states come); Ctrl+Z brings them back", { toRandom, randomStates, undone, ...(await state()) });

  // ---- 3b. only the intent changes: the generator cannot follow it, and a notice says what to do instead
  const ids0 = await c.eval(`return window.__v.model.features.filter(f => f.section === 'generated').map(f => f.id + ':' + Math.round(f.points[0])).join(' ')`);
  await c.eval(`document.querySelectorAll('.notice').forEach(n => n.remove()); const v = window.__v; v.setMode('source'); const e = v.editor; const t = e.state.doc.toString(); const i = t.indexOf('divided by a narrow sea.') + 'divided by a narrow sea.'.length; e.dispatch({ changes: { from: i, insert: ' There are no islands in between.' } });`);
  await sleep(600); await c.eval(`window.__v.setMode('map')`);
  const intentNotice = await waitFor(() => c.eval(`return [...document.querySelectorAll('.notice')].some(n => n.textContent.includes('reads only a few words'))`), 8000);
  step("Change only the intent: the map stays, and a notice says to change the lines or ask an AI", { intentNotice, same: ids0 === (await c.eval(`return window.__v.model.features.filter(f => f.section === 'generated').map(f => f.id + ':' + Math.round(f.points[0])).join(' ')`)), notice: await c.eval(`return [...document.querySelectorAll('.notice')].map(n => n.textContent).find(t => t.includes('intent'))`) });
  await shot("04b-intent-notice.png");
  await c.eval(`document.querySelectorAll('.notice').forEach(n => n.remove())`);

  // ---- 4. a new seed
  const seed0 = (await state()).seed;
  // the dice button at the top right of the tab (the same as the command "New seed for this map")
  const dice = await c.eval(`const b = window.__v.containerEl.querySelector('.view-actions [aria-label^="Try another map"]'); if (!b) return false; b.click(); return true`); await sleep(500);
  await waitFor(async () => (await state()).seed !== seed0, 5000); await sleep(2500);
  step("Try another map (dice button): same description, another map", { dice, seedBefore: seed0, ...(await state()), inFile: /seed: \d+/.exec(read(MAP) ?? "")?.[0] });
  await shot("05-new-seed.png");
  await c.eval(`window.__v.mapEditor.undo()`); await sleep(2500);
  step("Ctrl+Z brings the previous seed back", { seed: (await state()).seed, back: (await state()).seed === seed0 });

  // ---- 4b. lock the map: a snapshot next to it; a new seed in the text changes nothing generated
  const genIds = () => c.eval(`return window.__v.model.features.filter(f => f.section === 'generated').map(f => f.id + ':' + Math.round(f.points[0]) + ',' + Math.round(f.points[1])).join(' ')`);
  const beforeLock = await genIds();
  const panelBefore = await c.eval(`return { panel: !!document.querySelector('.zyx-maps-genpanel:not(.is-step2)'), toolbar: getComputedStyle(document.querySelector('.zyx-maps-toolbar')).display }`);
  await c.eval(`app.commands.executeCommandById('zyx-maps:lock')`); await sleep(500);
  const confirmAsked = await c.eval(`const b = document.querySelector('.modal button.mod-cta'); if (!b) return false; b.click(); return true`);
  await waitFor(() => read("Eldmoor/eldmoor.locked.json") !== null && /generation: locked/.test(read(MAP) ?? ""), 8000); await sleep(1500);
  await c.eval(`const v = window.__v; v.setMode('source'); const e = v.editor; const t = e.state.doc.toString(); const m = /seed: (\\d+)/.exec(t); e.dispatch({ changes: { from: m.index, to: m.index + m[0].length, insert: 'seed: 1' } });`);
  await sleep(600); await c.eval(`window.__v.setMode('map')`); await sleep(3000);
  const seedRefused = await c.eval(`document.querySelectorAll('.notice').forEach(n => n.remove()); app.commands.executeCommandById('zyx-maps:new-seed'); return [...document.querySelectorAll('.notice')].map(n => n.textContent).join(' | ')`);
  step("Lock generated map: a snapshot file; another seed in the text changes nothing generated", { snapshot: (read("Eldmoor/eldmoor.locked.json") ?? "").length, line: /generation: locked/.test(read(MAP) ?? ""), source: await c.eval(`return window.__v.genInfo.source`), same: beforeLock === (await genIds()), seedRefused, problems: (await state()).problems, panelBefore, confirmAsked, badge: await c.eval(`return document.querySelector('.zyx-maps-genpanel.is-step2')?.textContent ?? null`) });
  await c.eval(`const v = window.__v; v.setMode('source'); const e = v.editor; const t = e.state.doc.toString(); const i = t.search(/^seed: 1$/m); e.dispatch({ changes: { from: i, to: i + 7, insert: 'seed: ${seed0}' } }); v.setMode('map');`); await sleep(1500);

  // ---- 5. rename a generated village from the inspector
  const village = await c.eval(`const f = window.__v.model.features.find(f => f.section === 'generated' && f.type === 'settlement' && f.attrs.kind === 'village'); return f ? { id: f.id, x: f.points[0], y: f.points[1], name: f.label } : null`);
  await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${village.x}, ${village.y}); v.cam.zoomAt(3, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`); await sleep(600);
  const [vx, vy] = await screen(village.x, village.y);
  await mouse("mousePressed", vx, vy, 1); await mouse("mouseReleased", vx, vy); await sleep(500);
  const selected = await c.eval(`return window.__v.mapEditor.selected`);
  await c.eval(`const i = document.querySelector('.zyx-maps-inspector input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Hollow Ferry" }); await key("Enter", "Enter", 13);
  await waitFor(() => (read(MAP) ?? "").includes("Hollow Ferry"), 8000);
  step("Click a generated village, rename it in the inspector: an override in the text", { village, selected, override: (read(MAP) ?? "").split("\n").find((l) => l.includes("Hollow Ferry"))?.trim() });
  await shot("06-inspector.png");

  // ---- 6. paint land with the brush
  await key("Escape", "Escape", 27); await c.eval(`window.__v.fit()`); await sleep(400);
  { const [qx, qy] = await screen(60, 60); await mouse("mousePressed", qx, qy, 1); await mouse("mouseReleased", qx, qy); await sleep(200); } // a click on the map, as a person would before a key
  await key("b", "KeyB", 66); await sleep(300); await c.eval(`window.__v.mapEditor.brushSize = 40`);
  // open sea: the point of the map farthest from any land
  const sea = await c.eval(`const v = window.__v; const land = v.model.features.filter(f => f.type === 'landmass' && f.kind === 'area'); let best = null, bd = 0; for (let x = 600; x < 3500; x += 50) for (let y = 300; y < 1750; y += 50) { let d = Infinity; for (const f of land) for (let i = 0; i < f.points.length; i += 4) d = Math.min(d, Math.hypot(f.points[i] - x, f.points[i + 1] - y)); const ins = land.some((f) => { const p = f.points; let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }); if (!ins && d > bd) { bd = d; best = [x, y]; } } return best;`);
  const landBefore = ((read(MAP) ?? "").match(/is landmass\(/g) ?? []).length;
  const [p1x, p1y] = await screen(sea[0] - 80, sea[1] - 30), [p2x, p2y] = await screen(sea[0] + 80, sea[1] + 30);
  await drag(p1x, p1y, p2x, p2y, 20);
  await waitFor(() => ((read(MAP) ?? "").match(/is landmass\(/g) ?? []).length > landBefore, 8000); await sleep(1500);
  step("Brush (B): paint a new island in open sea", { at: sea, landBefore, landAfter: ((read(MAP) ?? "").match(/is landmass\(/g) ?? []).length, ...(await state()) });
  await shot("07-brush.png");
  await key("v", "KeyV", 86);

  // ---- 6b. move an island: what is on it comes along (select tool, drag the selected island)
  const isl = await c.eval(`const v = window.__v; const fs = v.model.features; const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
    let best = null; for (const l of fs.filter(f => f.type === 'landmass' && f.section === 'generated' && f.kind === 'area')) { const on = fs.filter(f => f.type === 'settlement' && inside(f.points[0], f.points[1], l.points)); if (on.length && (!best || on.length > best.on.length)) best = { id: l.id, on: on.map(f => ({ id: f.id, x: f.points[0], y: f.points[1] })), pts: l.points }; }
    if (!best) return null; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < best.pts.length; i += 2) { x0 = Math.min(x0, best.pts[i]); x1 = Math.max(x1, best.pts[i]); y0 = Math.min(y0, best.pts[i + 1]); y1 = Math.max(y1, best.pts[i + 1]); }
    const cand = []; for (let gx = 1; gx < 12; gx++) for (let gy = 1; gy < 12; gy++) { const x = x0 + (x1 - x0) * gx / 12, y = y0 + (y1 - y0) * gy / 12; if (inside(x, y, best.pts)) cand.push([x, y]); }
    return { id: best.id, on: best.on, box: [x0, y0, x1, y1], cand };`);
  let moveIsland = { island: null };
  if (isl) {
    await c.eval(`const v = window.__v; const [x0, y0, x1, y1] = ${JSON.stringify(isl.box)}; v.fit(); const s = Math.min(v.cam.w / (x1 - x0), v.cam.h / (y1 - y0)) / 3 / v.cam.scale; const [sx, sy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.zoomAt(s, sx, sy); const [cx, cy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.panBy(v.cam.w / 2 - cx, v.cam.h / 2 - cy); v.dirty = true;`); await sleep(700);
    let at = null;
    for (const [x, y] of isl.cand) { const [px, py] = await screen(x, y); await mouse("mousePressed", px, py, 1); await mouse("mouseReleased", px, py); await sleep(150); if ((await c.eval(`return window.__v.mapEditor.selected`)) === isl.id) { at = [px, py]; break; } }
    if (at) {
      const scale = await c.eval(`return window.__v.cam.scale`);
      await drag(at[0], at[1], at[0] + 150, at[1] + 60, 16);
      await waitFor(() => /shift="/.test(read(MAP) ?? ""), 8000); await sleep(1500);
      const moved = await c.eval(`const fs = window.__v.model.features; return ${JSON.stringify(isl.on)}.map(o => { const f = fs.find(f => f.id === o.id); return f ? [Math.round(f.points[0] - o.x), Math.round(f.points[1] - o.y)] : null; })`);
      moveIsland = { island: isl.id, expected: [Math.round(150 / scale), Math.round(60 / scale)], settlementsMoved: moved, override: (read(MAP) ?? "").split("\n").find((l) => l.includes("shift="))?.trim().slice(0, 90), problems: (await state()).problems };
      await shot("07b-move-island.png");
    } else moveIsland = { island: isl.id, selected: false };
  }
  step("Move an island (select, then drag): its towns, rivers and relief come along", moveIsland);

  // ---- 6c. a long coastline (hundreds of points): zoomed in close, its points show as handles; drag one
  let coast = { island: isl?.id ?? null };
  if (isl) {
    const pt = await c.eval(`const v = window.__v; const f = v.model.features.find(f => f.id === '${isl.id}'); v.mapEditor.select(f); const i = 2 * Math.floor(f.points.length / 4); const x = f.points[i], y = f.points[i + 1]; const [sx, sy] = v.cam.toScreen(x, y); v.cam.zoomAt(14 / v.cam.scale, sx, sy); const [cx, cy] = v.cam.toScreen(x, y); v.cam.panBy(v.cam.w / 2 - cx, v.cam.h / 2 - cy); v.mapEditor.zoomed(); v.dirty = true; return { i: i / 2, x, y, n: f.points.length / 2 };`);
    await sleep(600);
    const handles = await c.eval(`return window.__v.mapEditor.handlesFor(window.__v.mapEditor.feature())`);
    const [hx, hy] = await screen(pt.x, pt.y);
    await shot("07c-coast-handles.png");
    await drag(hx, hy, hx + 30, hy + 20, 8);
    await waitFor(() => c.eval(`const f = window.__v.model.features.find(f => f.id === '${isl.id}'); return Math.abs(f.points[${pt.i * 2}] - ${pt.x}) > 1`), 8000); await sleep(800);
    coast = { island: isl.id, points: pt.n, handles, moved: await c.eval(`const f = window.__v.model.features.find(f => f.id === '${isl.id}'); return [Math.round(f.points[${pt.i * 2}] - ${pt.x}), Math.round(f.points[${pt.i * 2 + 1}] - ${pt.y})]`), stillShifted: /shift="/.test(read(MAP) ?? ""), problems: (await state()).problems };
  }
  step("A coastline of hundreds of points: zoomed in, its handles show; dragging one moves that point", coast);

  // ---- 6d. moving land, again and again: a generated island after its coast was edited, and the island
  // painted with the brush (hand-drawn, like Lokahonoa in the tutorial walk-through). Each time the outline moves exactly
  // by the drag (once, not twice), and everything that was on it moves with it.
  const moveAndCheck = async (id) => {
    const snap = await c.eval(`const v = window.__v, fs = v.model.features; const l = fs.find(f => f.id === '${id}'); const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
      // what is on it, not on other land it was moved over (another land's towns rightly stay where they are)
      const onOther = (f) => fs.some(o => o !== l && o.type === 'landmass' && o.kind === 'area' && inside(f.points[0], f.points[1], o.points));
      const on = fs.filter(f => f !== l && f.type !== 'landmass' && f.kind !== 'none' && f.section !== 'inherited' && inside(f.points[0], f.points[1], l.points) && !onOther(f)).map(f => ({ id: f.id, x: f.points[0], y: f.points[1] }));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < l.points.length; i += 2) { x0 = Math.min(x0, l.points[i]); x1 = Math.max(x1, l.points[i]); y0 = Math.min(y0, l.points[i + 1]); y1 = Math.max(y1, l.points[i + 1]); }
      const cand = []; for (let gx = 1; gx < 12; gx++) for (let gy = 1; gy < 12; gy++) { const x = x0 + (x1 - x0) * gx / 12, y = y0 + (y1 - y0) * gy / 12; if (inside(x, y, l.points)) cand.push([x, y]); }
      return { p0: [l.points[0], l.points[1]], on, box: [x0, y0, x1, y1], cand };`);
    await c.eval(`const v = window.__v; v.mapEditor.select(null); const [x0, y0, x1, y1] = ${JSON.stringify(snap.box)}; v.fit(); const s = Math.min(v.cam.w / (x1 - x0), v.cam.h / (y1 - y0)) / 3 / v.cam.scale; const [sx, sy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.zoomAt(s, sx, sy); const [cx, cy] = v.cam.toScreen((x0 + x1) / 2, (y0 + y1) / 2); v.cam.panBy(v.cam.w / 2 - cx, v.cam.h / 2 - cy); v.dirty = true;`); await sleep(600);
    let at = null;
    for (const [x, y] of snap.cand) { const [px, py] = await screen(x, y); await mouse("mousePressed", px, py, 1); await mouse("mouseReleased", px, py); await sleep(120); if ((await c.eval(`return window.__v.mapEditor.selected`)) === id) { at = [px, py]; break; } }
    if (!at) return { id, selected: false };
    const scale = await c.eval(`return window.__v.cam.scale`); const d = [Math.round(-120 / scale), Math.round(-50 / scale)];
    const text0 = read(MAP);
    await drag(at[0], at[1], at[0] - 120, at[1] - 50, 16);
    await waitFor(() => read(MAP) !== text0, 8000); await sleep(2500); // the view merges twice: at once, and when generation is done
    const after = await c.eval(`const fs = window.__v.model.features; const l = fs.find(f => f.id === '${id}'); return { p0: [l.points[0], l.points[1]], on: ${JSON.stringify(snap.on)}.map(o => { const f = fs.find(f => f.id === o.id); return f ? [f.points[0] - o.x, f.points[1] - o.y] : null; }) };`);
    const near = (a, b) => Math.abs(a[0] - b[0]) <= 1.5 && Math.abs(a[1] - b[1]) <= 1.5;
    const outline = [after.p0[0] - snap.p0[0], after.p0[1] - snap.p0[1]];
    return { id, drag: d, outlineMovedOnce: near(outline, d), contents: snap.on.length, allContentsMoved: after.on.every((m) => m && near(m, outline)), stayed: snap.on.filter((o, k) => !after.on[k] || !near(after.on[k], outline)).map((o) => o.id), problems: (await state()).problems };
  };
  const again = isl ? await moveAndCheck(isl.id) : null;
  step("Move the island again after its coast was edited: outline once, contents along", again);
  const painted = await c.eval(`return window.__v.model.features.find(f => f.type === 'landmass' && f.section === 'layer' && f.kind === 'area' && !f.filled)?.id ?? null`);
  const paintedMove = painted ? await moveAndCheck(painted) : null;
  step("Move the island painted with the brush (hand-drawn): outline once, contents along", paintedMove);
  await c.eval(`window.__v.mapEditor.select(null); window.__v.fit()`); await sleep(300);
  await c.eval(`window.__v.fit()`); await sleep(300);
  await key("Escape", "Escape", 27);

  // ---- 7. a city: sub-map around the capital
  const cap = await c.eval(`const f = window.__v.model.features.find(f => f.id === 'capital'); return f ? [f.points[0], f.points[1]] : null`);
  await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${cap[0]}, ${cap[1]}); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`); await sleep(600);
  await key("m", "KeyM", 77); await sleep(200);
  const [ax, ay] = await screen(cap[0] - 24, cap[1] - 15), [bx, by] = await screen(cap[0] + 24, cap[1] + 15);
  await drag(ax, ay, bx, by);
  await waitFor(() => c.eval(`return !!document.querySelector('.modal input[type=text]')`), 4000);
  await c.eval(`const i = document.querySelector('.modal input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Capital" }); await sleep(200);
  await shot("08-submap-dialog.png");
  await key("Enter", "Enter", 13);
  const CITY = `${DIR}/cities/capital.zyxm`;
  await waitFor(() => read(CITY) !== null);
  await waitFor(() => (read(MAP) ?? "").includes("submap("), 6000); // the world is saved a moment after the city file
  step("Sub-map (M) around the capital: a city map and a submap line", { city: read(CITY) !== null, line: (read(MAP) ?? "").split("\n").find((l) => l.includes("submap("))?.trim() });
  await c.eval(`const f = app.vault.getAbstractFileByPath('${CITY}'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view;`);
  await waitFor(() => c.eval(`return window.__v.genInfo?.source !== 'none'`), 30000); await sleep(1500); await c.eval(`window.__v.fit()`); await sleep(500);
  step("The city opens generated, inside the world's coast and rivers", await state());
  await shot("09-city.png");

  // ---- 8. an edit from outside Obsidian, as an AI agent makes it
  write(CITY, read(CITY).replace(/\n*$/, "\n\nstory is layer():\n  inn is building(name=\"The Lantern\", kind=inn, x=1280, y=800)\n"));
  const reloaded = await waitFor(() => c.eval(`return !!window.__v.model.features.find(f => f.id === 'inn')`), 8000); await sleep(800);
  step("The city's file changed on disk (an AI agent's edit): the view reloads", { reloaded });
  // a mistake: the problem shows under the map
  write(CITY, read(CITY).replace('kind=inn', 'kind=tavern'));
  await waitFor(async () => (await state()).problems.length > 0, 8000); await sleep(500);
  step("A mistake in the text: listed under the map", { problems: (await state()).problems });
  await shot("10-problems.png");
  write(CITY, read(CITY).replace('kind=tavern', 'kind=inn')); await sleep(1200);

  // ---- 8b. a locked world stays locked (ADR 0009, 0010): there is no unlock, and it shows its snapshot
  await c.eval(`const f = app.vault.getAbstractFileByPath('${MAP}'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view;`);
  await waitFor(() => c.eval(`return window.__v.genInfo?.source === 'locked'`), 15000);
  step("A locked world stays locked: no unlock command, and it shows its saved snapshot", { line: /generation: locked/.test(read(MAP) ?? ""), noUnlock: await c.eval(`return !app.commands.commands['zyx-maps:unlock']`), source: await c.eval(`return window.__v.genInfo.source`), snapshotKept: read("Eldmoor/eldmoor.locked.json") !== null });

  // ---- 8c. a region of a generated world (ADR 0011, issue #12): the sub-map tool on the test world Thettana (locked);
  // the region opens drawn from it, with its kingdoms and towns, and its panel offers New details
  const TH = "TestMaps/Thettana/thettana.zyxm", REG = "TestMaps/Thettana/regions/cora-coast.zyxm";
  await c.eval(`const f = app.vault.getAbstractFileByPath('${TH}'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view;`);
  await waitFor(() => c.eval(`return window.__v.genInfo?.source === 'locked'`), 20000); await sleep(800);
  await c.eval(`window.__v.fit()`); await sleep(400);
  await key("m", "KeyM", 77); await sleep(200);
  { const [ax, ay] = await screen(1380, 600), [bx, by] = await screen(1880, 880); await drag(ax, ay, bx, by); }
  await waitFor(() => c.eval(`return !!document.querySelector('.modal input[type=text]')`), 4000);
  const regionLevel = await c.eval(`return document.querySelector('.modal select')?.value ?? null`);
  await c.eval(`const i = document.querySelector('.modal input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Cora Coast" }); await sleep(200);
  await shot("09b-region-dialog.png");
  await key("Enter", "Enter", 13);
  const regionMade = await waitFor(() => read(REG) !== null, 30000);
  if (regionMade) await waitFor(() => c.eval(`return !!app.vault.getAbstractFileByPath('${REG}')`), 10000);
  await c.eval(`const f = app.vault.getAbstractFileByPath('${REG}'); if (!f) return; const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view;`);
  await waitFor(() => c.eval(`return (window.__v.model?.features.filter(f => f.type === 'state').length ?? 0) > 0`), 30000); await sleep(1500); await c.eval(`window.__v.fit()`); await sleep(600);
  const reg = await c.eval(`const v = window.__v, fs = v.model.features; return { states: fs.filter(f => f.type === 'state').length, towns: fs.filter(f => f.type === 'settlement' && f.label).length, zyx: fs.some(f => f.type === 'settlement' && f.label === 'Zyx'), note: document.querySelector('.zyx-maps-gennote')?.textContent ?? '', button: [...document.querySelectorAll('.zyx-maps-genbtn')].map(b => b.textContent.trim()) }`);
  step("A region of a generated world: drawn from it at finer detail, with its kingdoms and towns", { regionMade, level: regionLevel, copied: /inherited\(/.test(read(REG) ?? ""), ...reg, worldRegion: regionMade && reg.states > 0 && reg.towns > 10 && reg.zyx && /finer detail/.test(reg.note) && reg.button.includes("New details") && !/inherited\(/.test(read(REG) ?? ""), problems: (await state()).problems });
  await shot("09c-region.png");
  await c.eval(`const f = app.vault.getAbstractFileByPath('${MAP}'); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view;`);
  await waitFor(() => c.eval(`return window.__v.genInfo?.source === 'locked'`), 15000); await sleep(600);

  // ---- 9. export
  await c.eval(`app.commands.executeCommandById('zyx-maps:export-svg')`); await sleep(700);
  step("Export dialog", { settings: await c.eval(`return [...document.querySelectorAll('.modal .setting-item-name')].map(e => e.textContent)`) });
  await shot("11-export.png");
  await c.eval(`document.querySelector('.modal-close-button')?.click()`);
} finally {
  // the checks that must hold: a false (or missing) one fails the run, so a regression cannot pass unseen
  const MUST = ["seedField", "seedUsed", "dice", "saved", "intentNotice", "same", "back", "line", "handles", "stillShifted", "outlineMovedOnce", "allContentsMoved", "reloaded", "city", "noUnlock", "snapshotKept", "confirmAsked", "randomWorld", "statesDrawn", "allTicks", "typeLine", "toRandom", "undone", "worldRegion"];
  const failed = [];
  for (const st of report.steps) {
    for (const k of MUST) if (k in st && st[k] === false) failed.push(`${st.name}: ${k}`);
    if (st.name.startsWith("A locked world") && st.source !== "locked") failed.push(`${st.name}: source ${st.source}`);
    if (st.settlementsMoved && st.expected && !st.settlementsMoved.every((m) => m && Math.abs(m[0] - st.expected[0]) <= 1 && Math.abs(m[1] - st.expected[1]) <= 1)) failed.push(`${st.name}: settlementsMoved`);
    if (st.problems?.length && !st.name.startsWith("A mistake")) failed.push(`${st.name}: problems ${st.problems.join("; ")}`);
  }
  if (report.steps.length < 19) failed.push(`only ${report.steps.length} of 19 steps ran`);
  report.failed = failed;
  console.log(failed.length ? "FAILED:\n  " + failed.join("\n  ") : `PASSED: ${report.steps.length} steps`);
  if (failed.length) process.exitCode = 1;
  fs.writeFileSync(path.join(IMG, "tutorial-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
