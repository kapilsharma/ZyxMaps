// M6 check in a sandboxed Obsidian: city generation in the view, the parchment style (per map and as the
// project's default), and exports in a style, on a throwaway copy of the test vault.
// Writes ZyxMapsDocs/milestones/m6-data/. Usage: npm run build && node tools/bench/m6-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m6-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TH = "TestMaps/Thettana/thettana.zyxm", ZYX = "TestMaps/Thettana/cities/zyx.zyxm", PROJ = "TestMaps/Thettana/Thettana.zyxmaps";
const report = { steps: [] };
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const read = (p) => { try { return fs.readFileSync(path.join(VAULT, p), "utf8"); } catch { return null; } };
const write = (p, t) => { fs.mkdirSync(path.dirname(path.join(VAULT, p)), { recursive: true }); fs.writeFileSync(path.join(VAULT, p), t); };
const waitFor = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await pred()) return true; await sleep(100); } return false; };
const step = (name, data) => { report.steps.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const open = (p) => c.eval(`let f = null; for (let i = 0; i < 60 && !f; i++) { f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); if (!f) await new Promise(r => setTimeout(r, 50)); } const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); app.workspace.setActiveLeaf(leaf, { focus: true }); window.__v = leaf.view; const t = performance.now(); while (leaf.view.genInfo?.source === 'none' && performance.now() - t < 20000) await new Promise(r => setTimeout(r, 20)); window.__v.fit?.(); window.__v.mapEl?.focus(); return leaf.view.file.path;`);
const pngSize = (p) => { const b = fs.readFileSync(path.join(VAULT, p)); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), kb: Math.round(b.length / 1024) }; };
const viewState = () => c.eval(`const v = window.__v; const m = v.model; return { file: v.file?.path, style: m?.style ?? null, sea: v.mapEl.style.getPropertyValue('--zyx-maps-sea'), generated: m?.features.filter(f => f.section === 'generated').length, districts: m?.features.filter(f => f.type === 'district').map(f => f.label).filter(Boolean), source: v.genInfo?.source, ms: Math.round(v.genInfo?.ms ?? 0), problems: v.problems.map(p => p.code) }`);
try {
  await c.enablePlugin(); await sleep(1500);

  // ---- 6.1: Zoey Nyxx's city generates in the view
  await open(ZYX); await sleep(1200);
  const city = await viewState();
  step("Zyx opens generated: districts, wall and streets from the worker", { ...city, wall: await c.eval(`return window.__v.model.features.find(f => f.id === 'wall')?.points.length / 2`), streets: await c.eval(`return window.__v.model.features.filter(f => f.type === 'road' && f.attrs.kind === 'street').length`) });
  await shot("city.png");
  // Old Town is in step with the generated city
  await open("TestMaps/Thettana/districts/old-town.zyxm"); await sleep(1500);
  step("Old Town: its inherited outlines match the generated Zyx (no ZYXM036)", { problems: (await viewState()).problems, stale: await c.eval(`return window.__v.stale`) });
  await shot("old-town.png");

  // ---- 6.2: the project's default style: parchment
  await open(TH); await sleep(800);
  const atlas = await viewState();
  const proj = JSON.parse(read(PROJ)); proj.style = "parchment"; write(PROJ, JSON.stringify(proj, null, 2) + "\n");
  const followed = await waitFor(async () => (await viewState()).style === "parchment", 8000); await sleep(800);
  step("Thettana.zyxmaps gets style: parchment; the open map follows", { before: atlas.style, after: (await viewState()).style, followed, sea: (await viewState()).sea });
  await shot("parchment-world.png");
  // a map's own style: wins over the project's
  write(ZYX, read(ZYX).replace(/^seed:/m, "style: atlas\nseed:"));
  await open(ZYX); await sleep(1200);
  step("Zyx says style: atlas, which wins over the project's parchment", { style: (await viewState()).style });
  write(ZYX, read(ZYX).replace(/^style: atlas\n/m, "style: parchment\n")); await sleep(1500);
  step("... and style: parchment", { style: (await viewState()).style, sea: (await viewState()).sea });
  await shot("parchment-city.png");
  // an unknown style warns, and the map is drawn in atlas
  write(ZYX, read(ZYX).replace(/^style: parchment\n/m, "style: parchmnet\n")); await sleep(1500);
  step("A misspelt style: warning ZYXM038, drawn in atlas", { problems: (await viewState()).problems.filter((p) => p === "ZYXM038"), sea: (await viewState()).sea });
  write(ZYX, read(ZYX).replace(/^style: parchmnet\n/m, "")); await sleep(1000);

  // ---- exports in a style
  await open(TH); await sleep(800);
  const png = await c.eval(`return await window.__v.exportWith({ format: 'png', area: 'map', width: 2400, density: 1, allNames: false })`);
  step("PNG of Thettana in its project's parchment, 2400 px", { file: png, ...(png ? pngSize(png) : {}) });
  if (png) fs.copyFileSync(path.join(VAULT, png), path.join(OUT, "export-parchment.png"));
  const svg = await c.eval(`return await window.__v.exportWith({ format: 'svg', area: 'map', width: 1600, density: 1, allNames: true, style: 'atlas' })`);
  step("SVG of Thettana in atlas, chosen in the export dialog", { file: svg, atlas: svg ? !/ripples/.test(read(svg)) && read(svg).includes("#a9c7d9") : null });
  await c.eval(`app.commands.executeCommandById('zyx-maps:export-svg')`); await sleep(600);
  step("The export dialog has a Style choice", { settings: await c.eval(`return [...document.querySelectorAll('.modal .setting-item-name')].map(e => e.textContent)`), options: await c.eval(`return [...document.querySelectorAll('.modal select')][0] ? [...[...document.querySelectorAll('.modal select')][0].options].map(o => o.text) : null`) });
  await shot("export-dialog.png");
  await c.eval(`document.querySelector('.modal-close-button')?.click()`);

  // ---- embeds follow the map's style
  write("TestMaps/Style embed.md", "```zyxmap\nmap: TestMaps/Thettana/thettana.zyxm\nheight: 320\n```\n");
  await c.eval(`const f = app.vault.getAbstractFileByPath('TestMaps/Style embed.md') ?? await new Promise(r => setTimeout(() => r(app.vault.getAbstractFileByPath('TestMaps/Style embed.md')), 800)); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); await leaf.setViewState({ type: 'markdown', state: { file: f.path, mode: 'preview' } });`);
  await waitFor(() => c.eval(`return !!document.querySelector('.zyx-maps-embed svg')`), 10000); await sleep(500);
  step("An embed of Thettana is drawn in parchment", { parchment: await c.eval(`return !!document.querySelector('.zyx-maps-embed svg #ripples')`) });
  await shot("embed-parchment.png");
} finally {
  fs.writeFileSync(path.join(OUT, "m6-check.json"), JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
