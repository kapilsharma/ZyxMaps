// The tutorial, walked through in a sandboxed Obsidian (ZyxMapsDocs/tutorial/HOME.md): a new project from
// the command, describing the world, a new seed, renaming a generated place, painting land, a city
// sub-map, an edit from outside (as an AI agent makes it), a mistake in the text, and the export dialog.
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
  await c.send("Input.insertText", { text: DIR }); await key("Enter", "Enter", 13);
  await waitFor(() => read(MAP) !== null);
  await waitFor(() => c.eval(`const v = app.workspace.activeLeaf?.view; if (v?.getViewType?.() !== 'zyx-maps-map') return false; window.__v = v; return v.genInfo?.source !== 'none'`), 30000); await sleep(1200);
  step("New map project 'Eldmoor': a folder, a project file and a generated world", { files: await c.eval(`return app.vault.getFiles().filter(f => f.path.startsWith('${DIR}/')).map(f => f.path)`), ...(await state()) });
  await shot("02-new-world.png");

  // ---- 2. the text
  await c.eval(`window.__v.setMode('source')`); await sleep(800);
  await shot("03-the-text.png");
  await c.eval(`window.__v.setMode('map')`); await sleep(400);

  // ---- 3. describe the world: change the intent and the land in the text (as typed in source mode)
  const before = (await state()).generated;
  const text = read(MAP)
    .replace(/"A large continent in the north, and a few islands around it\."/, '"Two continents, east and west, divided by a narrow sea."\n  "The western land is cold and mountainous; the eastern one green and warm."')
    .replace(/heartland is landmass\(name="Eldmoor", size=large, region=north\)/, 'heartland is landmass(name="Eldmoor", size=large, region=west)\n  varra is landmass(name="Varra", size=large, region=east)\n  peaks is mountain-range(name="The Grey Teeth", on=heartland, height=high)')
    .replace(/generate landmass\(count=4, size=small\)/, "generate landmass(count=2, size=small)");
  await c.eval(`const v = window.__v; v.setMode('source'); const e = v.editor; e.dispatch({ changes: { from: 0, to: e.state.doc.length, insert: ${JSON.stringify(text)} } });`);
  await sleep(600); await c.eval(`window.__v.setMode('map')`);
  await waitFor(async () => (await state()).land >= 4, 20000); await sleep(1500);
  step("Describe the world: two continents, a range; saved and generated again", { before, ...(await state()), saved: (read(MAP) ?? "").includes("Varra") });
  await shot("04-described.png");

  // ---- 4. a new seed
  const seed0 = (await state()).seed;
  await c.eval(`app.commands.executeCommandById('zyx-maps:new-seed')`); await sleep(500);
  await waitFor(async () => (await state()).seed !== seed0, 5000); await sleep(2500);
  step("New seed for this map: same description, another map", { seedBefore: seed0, ...(await state()), inFile: /seed: \d+/.exec(read(MAP) ?? "")?.[0] });
  await shot("05-new-seed.png");
  await c.eval(`window.__v.mapEditor.undo()`); await sleep(2500);
  step("Ctrl+Z brings the previous seed back", { seed: (await state()).seed, back: (await state()).seed === seed0 });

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
  step("Sub-map (M) around the capital: a city map and a submap line", { city: read(CITY) !== null, line: (read(MAP) ?? "").split("\n").find((l) => l.startsWith("submap(")) });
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

  // ---- 9. export
  await c.eval(`app.commands.executeCommandById('zyx-maps:export-svg')`); await sleep(700);
  step("Export dialog", { settings: await c.eval(`return [...document.querySelectorAll('.modal .setting-item-name')].map(e => e.textContent)`) });
  await shot("11-export.png");
  await c.eval(`document.querySelector('.modal-close-button')?.click()`);
} finally {
  fs.writeFileSync(path.join(IMG, "tutorial-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
