// M1 acceptance check in a sandboxed Obsidian: open the Thettana test maps, measure pan/zoom,
// exercise source mode, problems, outside edits (A3) and SVG export. Writes screenshots and a JSON
// report to ZyxMapsDocs/milestones/m1-data/.   Usage: npm run build && node tools/bench/m1-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, stats, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m1-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const open = (p) => c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); await new Promise(r => setTimeout(r, 1500)); window.__v = leaf.view; return { type: leaf.view.getViewType(), problems: leaf.view.problems?.length ?? null, features: leaf.view.model?.features.length ?? null }`);
try {
  await c.enablePlugin();
  const MAP = "TestMaps/Handmade/thettana.zyxm";
  report.open = await open(MAP);
  await sleep(800); await shot("thettana-overview.png");

  // pan/zoom: 300 frames in to 32x, 120 frames pan, 300 frames out
  report.frames = await c.eval(`
    const v = window.__v, cam = v.cam; v.fit();
    const ax = cam.w * 0.45, ay = cam.h * 0.4, N = 300, f = Math.pow(32, 1 / N); const dt = [];
    await new Promise((res) => { let i = 0, last = 0; const tick = (now) => {
      if (last) dt.push(now - last); last = now;
      if (i < N) cam.zoomAt(f, ax, ay); else if (i < N + 120) cam.panBy(10 * Math.cos(i / 20), 6 * Math.sin(i / 20)); else cam.zoomAt(1 / f, ax, ay);
      v.renderer.draw(cam, now); if (++i < 2 * N + 120) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
    return dt;`);
  report.frameStats = stats(report.frames); delete report.frames;
  await c.eval("const v = window.__v, cam = v.cam; v.fit(); const z = v.model.features.find(f => f.id === 'zyx'); const [sx, sy] = cam.toScreen(z.points[0], z.points[1]); cam.zoomAt(5, sx, sy); cam.panBy(cam.w / 2 - sx, cam.h / 2 - sy); v.renderer.draw(cam, performance.now()); await new Promise(r => setTimeout(r, 600)); v.renderer.draw(cam, performance.now());");
  await sleep(300); await shot("thettana-zoomed.png");

  // source mode
  await c.eval("window.__v.setMode('source')"); await sleep(500); await shot("thettana-source.png");
  await c.eval("window.__v.setMode('map'); window.__v.fit();");

  // A3: an outside edit with mistakes shows problems, and the map keeps drawing
  const file = path.join(VAULT, MAP);
  const good = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, good.replace("aurel is settlement(", "aurel is setlement(").replace("kind=highway", "kind=motorway"));
  await sleep(2000);
  report.afterBadEdit = await c.eval("const v = window.__v; return { problems: v.problems.map(p => p.code + ' ' + p.line + ': ' + p.message), features: v.model.features.length }");
  await shot("thettana-problems.png");
  fs.writeFileSync(file, good); await sleep(2000);
  report.afterFix = await c.eval("return window.__v.problems.length");

  // export
  await c.eval("await window.__v.exportSvg()"); await sleep(500);
  const svgPath = path.join(VAULT, MAP.replace(/\.zyxm$/, ".svg"));
  report.export = { exists: fs.existsSync(svgPath), bytes: fs.existsSync(svgPath) ? fs.statSync(svgPath).size : 0 };

  // city map and project view
  report.city = await open("TestMaps/Handmade/cities/zyx.zyxm"); await sleep(800); await shot("zyx-city.png");
  report.project = await open("TestMaps/Handmade/Thettana.zyxmaps"); await sleep(800); await shot("project.png");
  report.memoryMB = await c.eval("return Math.round(performance.memory.usedJSHeapSize / 1048576)");
} finally {
  fs.writeFileSync(path.join(OUT, "m1-check.json"), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
