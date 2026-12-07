// Q1/Q2 benchmark: each renderer in a fresh window reload, scripted zoom/pan, frame stats, memory.
// Usage: node bench/q1.mjs [reps] [configs...]   configs like svg canvas pixi pixi+lod
import fs from "node:fs";
import path from "node:path";
import { launch, processMemory, machineInfo, stats, killSandbox } from "./obsidian.mjs";

const reps = +(process.argv[2] ?? 2);
const configs = process.argv.slice(3).length ? process.argv.slice(3) : ["svg-static", "svg", "canvas", "pixi"];
const out = path.resolve(import.meta.dirname, "../.bench");
fs.mkdirSync(out, { recursive: true });

const file = path.join(out, `q1-${process.argv.slice(3).join("_") || "all"}-${Date.now()}.json`);
await killSandbox();
const cdp = await launch();
const results = { machine: machineInfo(), when: new Date().toISOString(), runs: [] };
try {
  await cdp.enablePlugin();
  results.obsidian = await cdp.eval("return { version: (()=>{try{return require('obsidian').apiVersion}catch(e){return 'n/a'}})(), electron: process.versions.electron, chrome: process.versions.chrome, gl: (() => { const c=document.createElement('canvas').getContext('webgl2'); const e=c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })() }");
  for (let rep = 0; rep < reps; rep++) for (const cfg of configs) {
    const [name, lodFlag] = cfg.split("+");
    await cdp.reload();
    // world generated before the baseline, so memory deltas are the renderer's own
    const world = await cdp.eval("const w = zyxSpike.getWorld(); return { ...w.stats, rings: w.rings.length, rivers: w.rivers.length, markers: w.markers.length, labels: w.labels.length };");
    await cdp.gc();
    const heap0 = await cdp.eval("return performance.memory.usedJSHeapSize / 1048576");
    const proc0 = processMemory();
    const timings = await cdp.eval(`const v = await zyxSpike.open('${name}', ${lodFlag === "lod"}); window.__v = v; return v.timings;`);
    const lodInfo = await cdp.eval("const v = window.__v; if (v.prewarmDone && !location.hash.includes('nowarm')) await v.prewarmDone; return v.lod ? { prewarmMs: v.timings.prewarmMs, prewarmBandsMs: v.timings.prewarmBandsMs, buildMs: v.lod.buildMs, bandVertices: v.lod.bands.map(b => b.vertices), bandMinZoom: v.lod.bands.map(b => b.minZoom), tierZoom: v.lod.tierZoom } : null");
    await new Promise((r) => setTimeout(r, 500));
    const frames = name.startsWith("svg") ? 60 : 300;
    const b = await cdp.eval(`return await window.__v.bench({ zoomTo: 64, frames: ${frames} })`);
    await cdp.gc();
    const heap1 = await cdp.eval("return performance.memory.usedJSHeapSize / 1048576");
    const proc1 = processMemory();
    const byPhase = {};
    for (const p of new Set(b.phase)) byPhase[p] = { frame: stats(b.dt.filter((_, i) => b.phase[i] === p)), draw: stats(b.draw.slice(1).filter((_, i) => b.phase[i] === p)) };
    const run = {
      cfg, rep, world, timings, lodInfo, idle: stats(b.idle), frame: stats(b.dt), draw: stats(b.draw), byPhase,
      heapMB: { before: Math.round(heap0), after: Math.round(heap1), delta: Math.round(heap1 - heap0) },
      process: { before: proc0, after: proc1 },
      raw: { dt: b.dt, draw: b.draw, phase: b.phase, band: b.band, zoom: b.zoom },
    };
    run.frames = frames; results.runs.push(run);
    fs.writeFileSync(file, JSON.stringify(results));
    console.log(cfg, rep, "ttfr", Math.round(timings.firstRenderMs), "frame", JSON.stringify(run.frame), "draw p95", run.draw.p95, "heapΔ", run.heapMB.delta, "renderer", proc1.renderer?.privateMB, "gpu", proc1["gpu-process"]?.privateMB);
  }
} finally {
  console.log("wrote", file);
  cdp.close(); cdp.proc.kill(); await killSandbox();
}
