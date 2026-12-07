// M2 check in a sandboxed Obsidian: open the test maps, record generation time and pan/zoom frames,
// take screenshots. Writes ZyxMapsDocs/milestones/m2-data/.   Usage: npm run build && node tools/bench/m2-check.mjs
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, stats, VAULT } from "./obsidian.mjs";

const OUT = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/milestones/m2-data");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
await killSandbox();
const c = await launch();
const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
try {
  await c.enablePlugin();
  for (const [key, file] of [["intent", "TestMaps/Intent/intent-world.zyxm"], ["thettana", "TestMaps/Thettana/thettana.zyxm"]]) {
    report[key] = await c.eval(`const f = app.vault.getAbstractFileByPath(${JSON.stringify(file)}); const leaf = app.workspace.getLeaf(false); await leaf.openFile(f); await new Promise(r => setTimeout(r, 2000)); window.__v = leaf.view; const v = leaf.view;
      return { problems: v.problems.map(p => p.code + ' ' + p.message), features: v.model.features.length, generated: v.model.features.filter(f => f.section === 'generated').length, landCells: v.model.terrain?.height.length ?? 0, genMs: Math.round(v.genMs) }`);
    await sleep(500); await shot(`${key}-overview.png`);
    const dt = await c.eval(`
      const v = window.__v, cam = v.cam; v.fit();
      const ax = cam.w * 0.4, ay = cam.h * 0.35, N = 240, f = Math.pow(24, 1 / N); const dt = [];
      await new Promise((res) => { let i = 0, last = 0; const tick = (now) => {
        if (last) dt.push(now - last); last = now;
        if (i < N) cam.zoomAt(f, ax, ay); else if (i < N + 90) cam.panBy(10 * Math.cos(i / 20), 6 * Math.sin(i / 20)); else cam.zoomAt(1 / f, ax, ay);
        v.renderer.draw(cam, now); if (++i < 2 * N + 90) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
      v.fit(); return dt;`);
    report[key].frames = stats(dt);
    report[key].slowFrames = dt.map((d, i) => [i, Math.round(d)]).filter(([, d]) => d > 33).map(([i, d]) => `#${i} ${d} ms (${i < 240 ? "zoom in" : i < 330 ? "pan" : "zoom out"})`);
    await c.eval("const v = window.__v, cam = v.cam; cam.zoomAt(4, cam.w * 0.4, cam.h * 0.3); v.renderer.draw(cam, performance.now()); await new Promise(r => setTimeout(r, 500)); v.renderer.draw(cam, performance.now());");
    await sleep(300); await shot(`${key}-zoomed.png`);
  }
} finally {
  fs.writeFileSync(path.join(OUT, "m2-check.json"), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
  fs.rmSync(VAULT, { recursive: true, force: true });
}
