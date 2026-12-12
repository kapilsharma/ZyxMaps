// M4 check in a sandboxed Obsidian: sub-maps and zoom, with real mouse and keyboard events (DevTools
// Input domain) on a throwaway copy of the test vault. Writes ZyxMapsDocs/milestones/m4-data/.
// Usage: npm run build && node tools/bench/m4-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m4-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TH = "TestMaps/Handmade/thettana.zyxm";
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const mouse = (type, x, y, buttons = 0, modifiers = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, modifiers });
const key = (k, code, vk, modifiers = 0) => c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }).then(() => c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }));
const read = (p) => { try { return fs.readFileSync(path.join(VAULT, p), "utf8"); } catch { return null; } };
const waitFor = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await pred()) return true; await sleep(100); } return false; };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const open = (p) => c.eval(`let f = null; for (let i = 0; i < 60 && !f; i++) { f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); if (!f) await new Promise(r => setTimeout(r, 50)); } const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit(); window.__v.mapEl.focus(); return leaf.view.file.path;`);
const screen = (x, y) => c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${x}, ${y}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
const viewState = () => c.eval(`const v = window.__v; return { file: v.file?.path, problems: v.problems.map(p => p.code), inherited: v.model.features.filter(f => f.section === 'inherited').map(f => f.id) };`);
// in step 1 (ADR 0009) the map is only looked at: tools need it locked, as a person locks it from the panel
const lockTH = async () => { if (/generation: locked/.test(read(TH) ?? "")) return; await c.eval(`app.commands.executeCommandById('zyx-maps:lock')`); await sleep(500); await c.eval(`document.querySelector('.modal button.mod-cta')?.click()`); await waitFor(() => /generation: locked/.test(read(TH) ?? ""), 8000); await sleep(1500); };
try {
  await c.enablePlugin();
  // ---- 4.1: a sub-map around Harrow, drawn with the Sub-map tool
  await open(TH); await lockTH();
  await c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(1216, 858); v.cam.zoomAt(4, sx, sy); v.cam.panBy(v.cam.w / 2 - sx, v.cam.h / 2 - sy); v.dirty = true;`);
  await sleep(400);
  await key("m", "KeyM", 77);
  const icon = await c.eval(`return !!window.__v.contentEl.querySelector('.zyx-maps-toolbar button.is-active svg')`);
  const [ax, ay] = await screen(1196, 845), [bx, by] = await screen(1236, 870);
  await mouse("mousePressed", ax, ay, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10, 1); await mouse("mouseReleased", bx, by);
  const modal = await waitFor(() => c.eval(`return !!document.querySelector('.modal-container .modal')`), 3000);
  await shot("submap-dialog.png");
  await c.eval(`const i = document.querySelector('.modal input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "Harrow" }); await key("Enter", "Enter", 13);
  const child = "TestMaps/Handmade/cities/harrow.zyxm";
  const created = await waitFor(() => read(child) !== null);
  const parentLine = await waitFor(() => /\nsubmap\(map=\[\[harrow\]\], area="[\d. ]+", level=city\)\n/.test(read(TH) ?? ""));
  const head = (read(child) ?? "").split("\n").slice(0, 14).join("\n");
  step("Sub-map tool: a rectangle around Harrow, named Harrow, makes cities/harrow.zyxm and a submap line", { icon, modal, created, parentLine, head });
  // the submap line is one edit in the parent: undo and redo it (the child file stays: deleting files is the author's call)
  await c.eval(`window.__v.mapEl.focus()`); await key("z", "KeyZ", 90, 2);
  const lineGone = await waitFor(() => !(read(TH) ?? "").includes("[[harrow]]"), 4000);
  await key("y", "KeyY", 89, 2);
  step("Ctrl+Z removes the submap line from the parent, Ctrl+Y puts it back", { lineGone, back: await waitFor(() => (read(TH) ?? "").includes("[[harrow]]"), 4000) });
  // the child opens with its inherited outlines, read-only, and no problems
  await open(child); await sleep(500);
  step("The new city opens: inherited Aurelan coast, no problems", await viewState());
  await shot("submap-child.png");

  // ---- 4.2: drill-down from Thettana into Zyx with the mouse wheel, then back out
  await open(TH); await sleep(800);
  // frame times and what is on screen, sampled in the page on every animation frame
  await c.eval(`window.__frames = []; let last = performance.now(); const tick = (t) => { const v = window.__v; const n = v.levels.neighbour; window.__frames.push({ dt: t - last, file: v.file?.path, n: n ? n.role + ':' + n.path : null, main: v.renderer?.canvas.style.opacity, nb: n?.renderer.canvas.style.opacity }); last = t; if (window.__frames.length < 20000) requestAnimationFrame(tick); }; requestAnimationFrame(tick);`);
  const [zx, zy] = await screen(1211, 622); // the mouth of the Silverrun, in Zyx's area
  const wheel = async (dy, n, gap = 30) => { for (let k = 0; k < n; k++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: zx, y: zy, deltaX: 0, deltaY: dy }); await sleep(gap); } };
  const t0 = await c.eval(`return performance.now()`);
  await wheel(-100, 40); await sleep(1500);
  step("After the switch: the same view in the same leaf now shows the city", await c.eval(`const v = window.__v, a = app.workspace.getMostRecentLeaf().view; return { err: v.lastSwitchError, same: v === a, vFile: v.file?.path ?? null, aFile: a.file?.path ?? null, aType: a.getViewType(), switches: v.switches, aSwitches: a.switches?.length, neighbour: a.levels?.neighbour?.path ?? null, rendererCanvases: a.contentEl?.querySelectorAll('canvas').length };`));
  await c.eval(`window.__v = app.workspace.getMostRecentLeaf().view`);
  const inState = await c.eval(`const v = window.__v; return { file: v.file.path, neighbour: v.levels.neighbour ? v.levels.neighbour.role + ':' + v.levels.neighbour.path : null, load: v.levels.lastLoad, switches: v.switches.map(s => s.from + ' -> ' + s.to), problems: v.problems.map(p => p.code) };`);
  step("Wheel into Zyx: the city loads, fades in and becomes the active map", inState);
  await shot("drill-in.png");
  await wheel(100, 40); await sleep(1500);
  const outState = await c.eval(`const v = window.__v; return { file: v.file.path, neighbour: v.levels.neighbour ? v.levels.neighbour.role + ':' + v.levels.neighbour.path : null, switches: v.switches.map(s => s.from + ' -> ' + s.to) };`);
  step("Wheel back out: Thettana is the active map again", outState);
  // half-way through the cross-fade: the city fills 80 % of what it can (opacity 0.5)
  await c.eval(`const v = window.__v; v.cam.fit(1179, 602, 1243, 642); v.cam.zoomAt(Math.sqrt(0.8), v.cam.w / 2, v.cam.h / 2); v.dirty = true;`);
  await sleep(1200);
  step("Half-way: the city at opacity 0.5 over a muted Thettana", await c.eval(`const v = window.__v, n = v.levels.neighbour; return { file: v.file.path, neighbour: n ? n.role + ':' + n.path : null, child: n?.renderer.canvas.style.opacity, parent: v.renderer.canvas.style.opacity };`));
  await shot("drill-fade.png");
  const frames = await c.eval(`return window.__frames`);
  const dts = frames.slice(2).map((f) => f.dt).sort((a, b) => a - b); const pct = (p) => Math.round(dts[Math.min(dts.length - 1, Math.floor(p * dts.length))] * 10) / 10;
  const switchFrames = frames.map((f, i) => (i && f.file !== frames[i - 1].file ? i : -1)).filter((i) => i > 0);
  const around = switchFrames.flatMap((i) => frames.slice(Math.max(1, i - 3), i + 4).map((f) => Math.round(f.dt * 10) / 10));
  const fadeSteps = [...new Set(frames.map((f) => f.nb).filter((x) => x && x !== "0" && x !== "1"))].length;
  step("Frames during the drill-down and back", { frames: frames.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: Math.round(dts[dts.length - 1] * 10) / 10, over33: dts.filter((d) => d > 33.4).length, aroundSwitches: around, fadeSteps });
  fs.writeFileSync(path.join(OUT, "drill-frames.json"), JSON.stringify(frames.map((f) => ({ ...f, dt: Math.round(f.dt * 10) / 10 }))));
  void t0;

  // ---- 4.3: Ctrl outlines every sub-map; a click flies into it; the breadcrumb goes back up
  await open(TH); await sleep(600);
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17, modifiers: 2 });
  await sleep(400);
  const outlines = await c.eval(`return [...window.__v.contentEl.querySelectorAll('.zyx-maps-submap-outline')].map(e => ({ label: e.textContent, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) }))`);
  step("Ctrl held on Thettana: every sub-map is outlined with its name", { outlines });
  await shot("ctrl-outlines.png");
  const [ox, oy] = await c.eval(`const el = [...window.__v.contentEl.querySelectorAll('.zyx-maps-submap-outline')].find(e => e.textContent === 'Zyx'); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await mouse("mousePressed", ox, oy, 1, 2); await mouse("mouseReleased", ox, oy, 0, 2);
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17, modifiers: 0 });
  const flew = await waitFor(() => c.eval(`return window.__v.file?.path === 'TestMaps/Handmade/cities/zyx.zyxm'`), 5000);
  await sleep(500);
  const crumbs = await c.eval(`return window.__v.contentEl.querySelector('.zyx-maps-crumbs')?.textContent ?? null`);
  step("A click on Zyx's outline flies into it and opens it; the breadcrumb shows the path", { flew, crumbs, switches: await c.eval(`return window.__v.switches.slice(-1).map(s => s.from + ' -> ' + s.to)`) });
  await shot("breadcrumb.png");
  // back up with the breadcrumb
  const [cx2, cy2] = await c.eval(`const el = window.__v.contentEl.querySelector('.zyx-maps-crumb:not(.is-current)'); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await mouse("mousePressed", cx2, cy2, 1); await mouse("mouseReleased", cx2, cy2);
  const wentUp = await waitFor(() => c.eval(`return window.__v.file?.path === ${JSON.stringify(TH)}`), 5000);
  step("A click on Thettana in the breadcrumb zooms out to it", { wentUp, crumbsNow: await c.eval(`const el = window.__v.contentEl.querySelector('.zyx-maps-crumbs'); return el && el.style.display !== 'none' ? el.textContent : null`) });
  // the command, from a city opened directly
  await open("TestMaps/Handmade/cities/zyx.zyxm"); await sleep(800);
  await c.eval(`app.commands.executeCommandById('zyx-maps:go-up')`);
  step("Command 'Go up to the parent map' from a city opened directly", { up: await waitFor(() => c.eval(`return window.__v.file?.path === ${JSON.stringify(TH)}`), 5000) });

  // ---- 4.4: keeping in step
  const ZYX = "TestMaps/Handmade/cities/zyx.zyxm";
  // as the M1 file was: no parent-hash (the test map itself is in step since slice 4.5)
  fs.writeFileSync(path.join(VAULT, ZYX), (read(ZYX) ?? "").replace(/, parent-hash="[0-9a-f]+"/, ""));
  await sleep(1500); // let Obsidian see the file written outside it before the view opens it (else its change event reloads the old text later)
  const before = read(ZYX);
  await open(ZYX); await sleep(1000);
  const stale = await waitFor(() => c.eval(`return window.__v.problems.some(p => p.code === 'ZYXM036')`), 5000);
  step("Zyx (made by hand in M1, no parent-hash): its inherited outlines are reported out of date", { stale, problems: await c.eval(`return window.__v.problems.map(p => p.code + ' ' + p.message)`) });
  const [rx, ry] = await c.eval(`const b = [...window.__v.contentEl.querySelectorAll('.zyx-maps-problem button')].find(b => b.textContent === 'Refresh'); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await mouse("mousePressed", rx, ry, 1); await mouse("mouseReleased", rx, ry);
  const refreshed = await waitFor(() => /inherited\(from=\[\[thettana\]\], area="1179 602 64 40", scale=40, parent-hash="[0-9a-f]{16}"\):/.test(read(ZYX) ?? ""), 6000);
  const after = read(ZYX) ?? "";
  const own = (t) => t.split("\n").filter((l) => /^(districts|streets|story) is layer|^ {2}(old_town|docks|market|wall|inn|arrival) is |^overrides:|^ {2}edit market/.test(l)).join("\n");
  step("Refresh: the inherited section gets the parent's outlines and a parent-hash; the city's own features are untouched", { refreshed, header: (read(ZYX) ?? "").split("\n").find((l) => l.startsWith("inherited(")), ownUnchanged: own(after) === own(before ?? ""), staleNow: await c.eval(`return window.__v.problems.some(p => p.code === 'ZYXM036')`), problems: await c.eval(`return window.__v.problems.map(p => p.code)`) });
  // the parent changes inside the area while the city is open: reported again
  fs.writeFileSync(path.join(VAULT, TH), (read(TH) ?? "").replace("1211.9,611.9", "1214.9,613.9"));
  step("Thettana's coast moved inside Zyx's area, on disk: the open city reports it at once", { staleAgain: await waitFor(() => c.eval(`return window.__v.problems.some(p => p.code === 'ZYXM036')`), 6000) });
  await c.eval(`app.commands.executeCommandById('zyx-maps:refresh-inherited')`);
  step("Command 'Refresh outlines inherited from the parent map'", { inStep: await waitFor(() => c.eval(`return !window.__v.problems.some(p => p.code === 'ZYXM036')`), 6000) });
  // a region map generates inside the land Thettana gives it
  await open(TH); await sleep(500);
  await key("m", "KeyM", 77);
  const [gx0, gy0] = await screen(900, 60), [gx1, gy1] = await screen(1800, 580);
  await mouse("mousePressed", gx0, gy0, 1); for (let k = 1; k <= 10; k++) await mouse("mouseMoved", gx0 + ((gx1 - gx0) * k) / 10, gy0 + ((gy1 - gy0) * k) / 10, 1); await mouse("mouseReleased", gx1, gy1);
  await waitFor(() => c.eval(`return !!document.querySelector('.modal input[type=text]')`), 3000);
  const level = await c.eval(`return document.querySelector('.modal select').value`);
  await c.eval(`const i = document.querySelector('.modal input[type=text]'); i.focus(); i.select();`);
  await c.send("Input.insertText", { text: "North Aurelan" }); await key("Enter", "Enter", 13);
  const REG = "TestMaps/Handmade/regions/north-aurelan.zyxm";
  await waitFor(() => read(REG) !== null);
  await open(REG); await sleep(1500);
  step("A region of Thettana: generated inside its inherited coast, with no land of its own", { level, ...(await c.eval(`const v = window.__v, fs = v.model.features; return { source: v.genInfo.source, inheritedLand: fs.filter(f => f.type === 'landmass' && f.section === 'inherited').length, generatedLand: fs.filter(f => f.type === 'landmass' && f.section === 'generated').length, rivers: fs.filter(f => f.type === 'river').length, settlements: fs.filter(f => f.type === 'settlement').length, problems: v.problems.map(p => p.code) };`)) });
  await shot("region.png");

  // ---- 4.5: from the world down to the district and back, with the wheel only
  await open(TH); await sleep(800);
  await c.eval(`window.__frames = []; let last = performance.now(); const tick = (t) => { const v = window.__v; window.__frames.push({ dt: t - last, file: v.file?.path }); last = t; if (window.__frames.length < 20000) requestAnimationFrame(tick); }; requestAnimationFrame(tick);`);
  const [dx, dy] = await screen(1203.5, 610); // inside Old Town, inside Zyx
  const notch = async (d, n) => { for (let k = 0; k < n; k++) { await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: dx, y: dy, deltaX: 0, deltaY: d }); await sleep(30); } };
  await notch(-100, 75); await sleep(1500);
  const deep = await c.eval(`const v = window.__v; return { file: v.file.path, crumbs: v.contentEl.querySelector('.zyx-maps-crumbs')?.textContent, neighbour: v.levels.neighbour?.path ?? null };`);
  step("Wheel from Thettana down through Zyx into Old Town", deep);
  await shot("district.png");
  await notch(100, 75); await sleep(1500);
  const top = await c.eval(`const v = window.__v; return { file: v.file.path, switches: v.switches.slice(-4).map(s => s.from.split('/').pop() + ' -> ' + s.to.split('/').pop()) };`);
  const fr = await c.eval(`return window.__frames`);
  const d2 = fr.slice(2).map((f) => f.dt).sort((a, b) => a - b); const q = (p) => Math.round(d2[Math.min(d2.length - 1, Math.floor(p * d2.length))] * 10) / 10;
  const sw = fr.map((f, i) => (i && f.file !== fr[i - 1].file ? i : -1)).filter((i) => i > 0);
  step("And back up to Thettana: frames over the whole path", { ...top, frames: fr.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(d2[d2.length - 1] * 10) / 10, over33: d2.filter((d) => d > 33.4).length, aroundSwitches: sw.flatMap((i) => fr.slice(Math.max(1, i - 2), i + 3).map((f) => Math.round(f.dt * 10) / 10)) });
  fs.writeFileSync(path.join(OUT, "deep-frames.json"), JSON.stringify(fr.map((f) => ({ ...f, dt: Math.round(f.dt * 10) / 10 }))));
} finally {
  fs.writeFileSync(path.join(OUT, "m4-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
