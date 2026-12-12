// M5 check in a sandboxed Obsidian: links to notes, renames, export, embeds and journeys, with real mouse
// and keyboard events (DevTools Input domain) on a throwaway copy of the test vault.
// Writes ZyxMapsDocs/milestones/m5-data/. Usage: npm run build && node tools/bench/m5-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m5-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TH = "TestMaps/Handmade/thettana.zyxm", ZYX = "TestMaps/Handmade/cities/zyx.zyxm";
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const mouse = (type, x, y, buttons = 0, modifiers = 0) => c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, modifiers });
const click = async (x, y, modifiers = 0) => { await mouse("mousePressed", x, y, 1, modifiers); await mouse("mouseReleased", x, y, 0, modifiers); };
const key = (k, code, vk, modifiers = 0) => c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }).then(() => c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }));
const read = (p) => { try { return fs.readFileSync(path.join(VAULT, p), "utf8"); } catch { return null; } };
const write = (p, t) => { fs.mkdirSync(path.dirname(path.join(VAULT, p)), { recursive: true }); fs.writeFileSync(path.join(VAULT, p), t); };
const waitFor = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await pred()) return true; await sleep(100); } return false; };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const open = (p) => c.eval(`let f = null; for (let i = 0; i < 60 && !f; i++) { f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); if (!f) await new Promise(r => setTimeout(r, 50)); } const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo?.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit?.(); window.__v.mapEl?.focus(); return leaf.view.file.path;`);
const screen = (x, y) => c.eval(`const v = window.__v; const [sx, sy] = v.cam.toScreen(${x}, ${y}); const b = v.mapEl.getBoundingClientRect(); return [b.left + sx, b.top + sy];`);
const backlinks = (note) => c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(note)}); if (!f) return null; const b = app.metadataCache.getBacklinksForFile(f); return [...(b.data?.keys?.() ?? Object.keys(b.data ?? {}))];`);
// in step 1 (ADR 0009) the map is only looked at: tools need it locked, as a person locks it from the panel
const lockTH = async (p = TH) => { if (/generation: locked/.test(read(p) ?? "")) return; await c.eval(`app.commands.executeCommandById('zyx-maps:lock')`); await sleep(500); await c.eval(`document.querySelector('.modal button.mod-cta')?.click()`); await waitFor(() => /generation: locked/.test(read(p) ?? ""), 8000); await sleep(1500); };
try {
  // the vault has the notes of Book 1 and the places the test maps link to (TestMaps/Book 1, TestMaps/Places)
  await c.enablePlugin(); await sleep(1500);
  await c.eval(`app.vault.setConfig('alwaysUpdateLinks', true)`); // Obsidian's "Automatically update internal links"

  // ---- 5.1: maps in Obsidian's link index
  step("Notes' backlinks list the maps that link to them", {
    aurelan: await backlinks("TestMaps/Places/Aurelan.md"), eel: await backlinks("TestMaps/Places/The Gilded Eel.md"), chapter3: await backlinks("TestMaps/Book 1/Book 1 - Chapter 3.md"),
    thettanaLinks: await c.eval(`return app.metadataCache.resolvedLinks[${JSON.stringify(TH)}]`), unresolved: await c.eval(`return app.metadataCache.unresolvedLinks[${JSON.stringify(TH)}]`),
  });
  // the backlinks pane of a note shows the map
  await c.eval(`const f = app.vault.getAbstractFileByPath('TestMaps/Places/Aurelan.md'); await app.workspace.getLeaf(false).openFile(f); app.workspace.rightSplit?.expand?.(); const leaf = app.workspace.getRightLeaf(false); await leaf.setViewState({ type: 'backlink', state: { file: 'TestMaps/Places/Aurelan.md' } }); app.workspace.revealLeaf(leaf);`);
  await sleep(1500);
  step("The backlinks pane of Aurelan's note", { text: await c.eval(`return [...document.querySelectorAll('.workspace-leaf-content[data-type=backlink] .tree-item-inner, .backlink-pane .search-result-file-title')].map(e => e.textContent).slice(0, 8)`) });
  await shot("backlinks.png");

  // ---- link a note from the inspector: Harrow, to a new note
  await open(TH); await sleep(800);
  await lockTH();
  let [hx, hy] = await screen(1216.4, 858.3);
  await click(hx, hy); await sleep(300);
  const sel = await c.eval(`return window.__v.mapEditor.selected`);
  const btn = await c.eval(`const b = [...window.__v.contentEl.querySelectorAll('.zyx-maps-note-row button')][0]; if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  if (btn) await click(btn[0], btn[1]);
  await waitFor(() => c.eval(`return !!document.querySelector('.prompt input')`), 3000);
  await c.send("Input.insertText", { text: "Harrow" }); await sleep(300); await key("Enter", "Enter", 13);
  const linked = await waitFor(() => /harrow is settlement\([^)]*note=\[\[Harrow\]\]/.test(read(TH) ?? ""), 6000);
  step("Inspector: Link a note… on Harrow, a new note \"Harrow\"", { selected: sel, linked, noteCreated: await waitFor(() => c.eval(`return !!app.vault.getMarkdownFiles().find(f => f.basename === 'Harrow')`), 3000), row: await c.eval(`return window.__v.contentEl.querySelector('.zyx-maps-note-row')?.textContent`) });
  await shot("note-linked.png");

  // ---- Ctrl-click on Zyx opens its note in a new tab
  await c.eval(`window.__v.mapEditor.select(null)`);
  const [zx, zy] = await screen(1211.5, 622.1);
  await click(zx, zy, 2); await sleep(800);
  step("Ctrl-click on Zyx opens its note in a new tab", { noteTabs: await c.eval(`const out = []; app.workspace.iterateAllLeaves(l => { if (l.view?.getViewType() === 'markdown') out.push(l.view.file?.path); }); return out;`) });

  // ---- renames: a note, then a map
  await c.eval(`await app.fileManager.renameFile(app.vault.getAbstractFileByPath('TestMaps/Places/Aurelan.md'), 'TestMaps/Places/Aurelan of the North.md')`);
  const noteRenamed = await waitFor(() => (read(TH) ?? "").includes("note=[[Aurelan of the North]]"), 6000);
  step("Rename the note Aurelan → Aurelan of the North: Thettana's link follows", { noteRenamed, backlinks: await backlinks("TestMaps/Places/Aurelan of the North.md") });
  await c.eval(`await app.fileManager.renameFile(app.vault.getAbstractFileByPath(${JSON.stringify(ZYX)}), 'TestMaps/Handmade/cities/zyx-city.zyxm')`);
  const mapRenamed = await waitFor(() => { const t = read(TH) ?? ""; return (t.includes("[[cities/zyx-city]]") || t.includes("[[zyx-city]]")) && (read("TestMaps/Handmade/districts/old-town.zyxm") ?? "").includes("[[zyx-city]]"); }, 8000);
  const oldTown = read("TestMaps/Handmade/districts/old-town.zyxm") ?? "";
  const atlasFollowed = await waitFor(() => (read("TestMaps/Book 1/Atlas.md") ?? "").includes("map: [[TestMaps/Handmade/cities/zyx-city]]"), 6000);
  step("Move the city zyx → zyx-city: Thettana's submap links and Old Town's parent follow", { atlasFollowed, mapRenamed, thettana: (read(TH) ?? "").split("\n").filter((l) => /zyx-city/.test(l)).map((l) => l.trim().slice(0, 120)), oldTown: oldTown.split("\n").filter((l) => /zyx/.test(l)).map((l) => l.trim().slice(0, 100)), problems: await c.eval(`return window.__v.problems?.map(p => p.code + " " + p.line + " " + p.message)`) });

  // ---- 5.2: export (E1, E2)
  const pngSize = (p) => { const b = fs.readFileSync(path.join(VAULT, p)); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), kb: Math.round(b.length / 1024) }; };
  const ZC = "TestMaps/Handmade/cities/zyx-city.zyxm";
  await open(TH); await sleep(1000);
  let t0 = Date.now();
  const wholePng = await c.eval(`return await window.__v.exportWith({ format: 'png', area: 'map', width: 1600, density: 1, allNames: true })`);
  step("PNG of the whole of Thettana, 1600 px wide", { file: wholePng, ms: Date.now() - t0, ...(wholePng ? pngSize(wholePng) : {}) });
  if (wholePng) fs.copyFileSync(path.join(VAULT, wholePng), path.join(OUT, "export-thettana.png"));
  t0 = Date.now();
  const big = await c.eval(`return await window.__v.exportWith({ format: 'png', area: 'map', width: 8192, density: 2, allNames: true })`);
  step("PNG of the whole of Thettana, 8192 px wide at 2× (drawn in 32 tiles)", { file: big, ms: Date.now() - t0, ...(big ? pngSize(big) : {}) });
  // the area in view: around Zyx and Harrow
  await c.eval(`const v = window.__v; v.cam.fit(1150, 560, 1290, 900); v.userMoved = true; v.dirty = true;`); await sleep(500);
  const areaPng = await c.eval(`return await window.__v.exportWith({ format: 'png', area: 'view', width: 2000, density: 2, allNames: false })`);
  step("PNG of the area in view (Zyx to Harrow), 2000 px at 2×", { file: areaPng, ...(areaPng ? pngSize(areaPng) : {}) });
  if (areaPng) fs.copyFileSync(path.join(VAULT, areaPng), path.join(OUT, "export-area.png"));
  const areaSvg = await c.eval(`return await window.__v.exportWith({ format: 'svg', area: 'view', width: 0, density: 1, allNames: false })`);
  const svgText = areaSvg ? read(areaSvg) ?? "" : "";
  step("SVG of the same area", { file: areaSvg, viewBox: /viewBox="([^"]+)"/.exec(svgText)?.[1], kb: Math.round(svgText.length / 1024), names: [...svgText.matchAll(/>([A-Z][^<]{1,30})<\/(?:text|textPath)>/g)].map((m) => m[1]).slice(0, 10) });
  // the dialog, with clicks: its defaults (whole map, PNG, 4096 px)
  const before = fs.statSync(path.join(VAULT, "TestMaps/Handmade/thettana.png")).mtimeMs;
  await c.eval(`app.commands.executeCommandById('zyx-maps:export-svg')`); await sleep(500);
  const dialog = await c.eval(`return [...document.querySelectorAll('.modal .setting-item-name')].map(e => e.textContent).filter(Boolean)`);
  await shot("export-dialog.png");
  const [ex, ey] = await c.eval(`const b = [...document.querySelectorAll('.modal button')].find(b => b.textContent === 'Export'); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await click(ex, ey);
  const saved = await waitFor(() => { try { return fs.statSync(path.join(VAULT, "TestMaps/Handmade/thettana.png")).mtimeMs > before && pngSize("TestMaps/Handmade/thettana.png").width === 4096; } catch { return false; } }, 15000);
  step("Export dialog (command \"Export map as SVG or PNG\"): Export with its defaults", { dialog, saved, ...pngSize("TestMaps/Handmade/thettana.png"), error: await c.eval(`return window.__v.lastExportError`) });
  void ZC;

  // ---- 5.3: maps in a note
  const ATLAS = "Checks/Atlas check.md";
  write(ATLAS, "# Atlas of Book 1\n\nThe world:\n\n```zyxmap\nmap: [[TestMaps/Handmade/thettana]]\nheight: 300\n```\n\nWhere Zoey lands, on the world map:\n\n```zyxmap\nmap: [[TestMaps/Handmade/thettana]]\narea: 1150 560 140 100\n```\n\nBy name only (the M0 spike has a map of that name too):\n\n```zyxmap\nmap: [[thettana]]\nheight: 120\n```\n\nThe city itself:\n\n```zyxmap\nmap: [[zyx-city]]\n```\n\nA mistake:\n\n```zyxmap\nmap: [[nowhere]]\n```\n");
  await sleep(800);
  await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(ATLAS)}); const leaf = app.workspace.getLeaf(false); await leaf.setViewState({ type: 'markdown', state: { file: f.path, mode: 'preview' } }); app.workspace.setActiveLeaf(leaf, { focus: true });`);
  const embedsReady = await waitFor(() => c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed-frame svg')].filter(x => x.getBoundingClientRect().width > 0).length >= 4`), 30000);
  const embeds = await c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed')].filter(e => e.getBoundingClientRect().width > 0).map(e => ({ caption: e.querySelector('.zyx-maps-embed-caption')?.textContent?.slice(0, 160) ?? null, error: e.querySelector('.zyx-maps-embed-error')?.textContent ?? null, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.querySelector('.zyx-maps-embed-frame')?.getBoundingClientRect().height ?? 0), viewBox: e.querySelector('svg')?.getAttribute('viewBox') ?? null }))`);
  step("A note with four zyxmap blocks: the world, an area of it, the city, and a mistake", { embedsReady, embeds });
  await shot("embeds.png");
  // the map changes: the embeds follow
  write(TH, (read(TH) ?? "").replace('label("Sea of Storms", x=3300, y=700, size=22)', 'label("Sea of Storms", x=3300, y=700, size=22)\n  label("Gulf of Zoey", x=1240, y=600, size=18)'));
  const followed = await waitFor(() => c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed svg')].filter(s => s.innerHTML.includes('Gulf of Zoey')).length`), 15000);
  step("A label added to Thettana's file shows in its embeds", { followed, inFile: (read(TH) ?? "").includes("Gulf of Zoey"), drawn: await c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.dataset.drawn)`), now: Date.now(), embedsWithIt: await c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed svg')].filter(s => s.innerHTML.includes('Gulf of Zoey')).length`) });
  // a click on the area opens the map there
  const [qx, qy] = await c.eval(`const f = [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed-frame')].filter(e => e.getBoundingClientRect().width > 0)[1]; f.scrollIntoView(); const r = f.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await sleep(300); await click(qx, qy);
  const opened = await waitFor(() => c.eval(`let ok = false; app.workspace.iterateAllLeaves(l => { if (l.view?.file?.path === ${JSON.stringify(TH)} && l.view.cam) ok = true; }); return ok;`), 15000);
  await sleep(800);
  step("A click on the area embed opens Thettana at that area", { opened, view: await c.eval(`const v = app.workspace.activeLeaf?.view; return v?.cam ? v.cam.view().map(x => Math.round(x)) : null`) });
  await shot("embed-opened.png");

  // ---- 5.4: journeys
  await open(TH); await sleep(800);
  await c.eval(`const v = window.__v; v.cam.fit(1120, 300, 1320, 900); v.userMoved = true; v.dirty = true;`); await sleep(400);
  await key("j", "KeyJ", 74);
  const [wx2, wy2] = await c.eval(`const i = window.__v.contentEl.querySelector('.zyx-maps-tool-options input'); const r = i.getBoundingClientRect(); return [r.left + 10, r.top + r.height / 2];`);
  await click(wx2, wy2); await c.send("Input.insertText", { text: "Zoey" });
  await c.eval(`window.__v.mapEl.focus()`);
  for (const [x, y] of [[1205.8, 335.8], [1216.4, 858.3], [1211.5, 622.1], [1290, 640]]) { const [sx, sy] = await screen(x, y); await click(sx, sy); await sleep(150); }
  await key("Enter", "Enter", 13);
  const worldJourney = await waitFor(() => /journey_1 is route\(who="Zoey", stops="aurel, harrow, zyx, stop_1"\):/.test(read(TH) ?? ""), 6000);
  await sleep(1200);
  step("Journey tool on Thettana: Who 'Zoey', clicks on Aurel, Harrow, Zyx and the sea, Enter", { worldJourney, lines: (read(TH) ?? "").split("\n").filter((l) => /journey|stop_1/.test(l)).map((l) => l.trim().slice(0, 110)), problems: await c.eval(`return window.__v.problems.map(p => p.code)`) });
  await shot("journey-world.png");
  await open("TestMaps/Handmade/cities/zyx-city.zyxm"); await sleep(800); await lockTH("TestMaps/Handmade/cities/zyx-city.zyxm");
  await key("j", "KeyJ", 74);
  for (const [x, y] of [[560, 180], [1050, 330]]) { const [sx, sy] = await screen(x, y); await click(sx, sy); await sleep(150); }
  await key("Enter", "Enter", 13);
  const cityJourney = await waitFor(() => /journey_1 is route\(who="Zoey", stops="arrival, inn"\):/.test(read("TestMaps/Handmade/cities/zyx-city.zyxm") ?? ""), 6000);
  step("And in the city: the barge's arrival, then the inn", { cityJourney });
  // the panel
  await c.eval(`app.commands.executeCommandById('zyx-maps:show-journeys')`); await sleep(1500);
  const panel = await c.eval(`const el = document.querySelector('.zyx-maps-journeys'); return el ? el.innerText.split(String.fromCharCode(10)).filter(Boolean) : null`);
  step("Show journeys: Zoey's journey across Thettana and the city, stops numbered, with their chapters", { panel });
  await shot("journeys-panel.png");
  const [px3, py3] = await c.eval(`const s = [...document.querySelectorAll('.zyx-maps-journey-stop')].find(e => e.textContent === 'Harrow'); const r = s.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];`);
  await click(px3, py3);
  const shown = await waitFor(() => c.eval(`const v = app.workspace.getActiveViewOfType(window.__v.constructor); if (!v || v.file?.path !== ${JSON.stringify(TH)}) return false; const [x0, y0, x1, y1] = v.cam.view(); return x0 < 1216.4 && x1 > 1216.4 && y0 < 858.3 && y1 > 858.3 && x1 - x0 < 400;`), 8000);
  step("A click on Harrow in the panel shows it on Thettana", { shown });

  // ---- 5.5: acceptance: the repo's atlas of Book 1, the journey, exports of both maps
  await c.eval(`const f = app.vault.getAbstractFileByPath('TestMaps/Book 1/Atlas.md'); const leaf = app.workspace.getLeaf(false); await leaf.setViewState({ type: 'markdown', state: { file: f.path, mode: 'preview' } }); app.workspace.setActiveLeaf(leaf, { focus: true });`);
  const atlasReady = await waitFor(() => c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed-frame svg')].filter(x => x.getBoundingClientRect().width > 0).length >= 4`), 30000);
  step("Atlas of Book 1 (TestMaps/Book 1/Atlas.md): the world, Zoey's way on it, the city and Old Town", { atlasReady, embeds: await c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed')].filter(e => e.getBoundingClientRect().width > 0).map(e => (e.querySelector('.zyx-maps-embed-caption')?.textContent ?? e.textContent).slice(0, 60))`), badges: await c.eval(`return [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-maps-embed svg #journey-stops text')].map(t => t.textContent).join(' ')`) });
  await shot("atlas.png");
  const backlinksCh1 = await backlinks("TestMaps/Book 1/Book 1 - Chapter 1.md");
  step("Chapter 1's backlinks include Thettana (Aurel's note)", { backlinksCh1 });
  await open(ZC); await sleep(800);
  const cityPng = await c.eval(`return await window.__v.exportWith({ format: 'png', area: 'map', width: 1600, density: 1, allNames: true })`);
  step("PNG of the city, 1600 px", { file: cityPng, ...(cityPng ? pngSize(cityPng) : {}) });
  if (cityPng) fs.copyFileSync(path.join(VAULT, cityPng), path.join(OUT, "export-zyx.png"));
} finally {
  fs.writeFileSync(path.join(OUT, "m5-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
