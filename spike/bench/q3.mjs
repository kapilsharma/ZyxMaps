// Q3: linked child maps. Create a child at a river mouth, then measure alignment and the switch.
import fs from "node:fs";
import path from "node:path";
import { launch, killSandbox, stats, VAULT } from "./obsidian.mjs";

const DATA = path.resolve(import.meta.dirname, "../../ZyxMapsDocs/spike/data");
const out = { };
fs.rmSync(path.join(VAULT, "spike-maps"), { recursive: true, force: true });
await killSandbox();
const c = await launch();
const png = (name, b64) => fs.writeFileSync(path.join(DATA, name), Buffer.from(b64, "base64"));
try {
  await c.enablePlugin();
  // 1. create the child
  out.create = await c.eval(`
    const { view, lm } = await zyxSpike.linked("switch"); window.__q3 = { view, lm };
    const w = view.world; const E = w.elevation; const elev = (x, y) => E.data[Math.round(y / E.cell) * E.w + Math.round(x / E.cell)]; let best = null; for (const r of w.rivers) if (elev(r[r.length-2], r[r.length-1]) < 0.5 && (!best || r.length > best.length)) best = r;
    const mx = best[best.length - 2], my = best[best.length - 1];
    const rect = [mx - 32, my - 20, mx + 32, my + 20];
    const info = await lm.createChild(rect);
    return { ...info, rect };`);
  out.parentFile = fs.readFileSync(path.join(VAULT, "spike-maps/world-synth.zyxm"), "utf8");
  out.childHead = fs.readFileSync(path.join(VAULT, out.create.file), "utf8").split("\n").slice(0, 14).join("\n");
  console.log("created", JSON.stringify(out.create));

  // 2. geometric offset: child outlines mapped back to parent coords vs parent geometry
  out.offset = await c.eval(`
    const { view, lm } = window.__q3; const ch = lm.children[0]; await lm.loadChild(ch);
    const R = ch.rect, k = ch.k, w = view.world;
    const segs = [];
    const addRing = (r, closed) => { const n = r.length / 2; for (let i = 0; i < n - (closed ? 0 : 1); i++) { const j = (i + 1) % n; segs.push([r[i*2], r[i*2+1], r[j*2], r[j*2+1]]); } };
    const near = (b) => !(b[2] < R[0]-1 || b[0] > R[2]+1 || b[3] < R[1]-1 || b[1] > R[3]+1);
    const bandSegs = (lands, rivers) => { segs.length = 0; for (const l of lands) { const bb = l.bbox ?? [0,0,1e9,1e9]; if (!near(bb)) continue; addRing(l.outer, true); l.holes.forEach(h => addRing(h, true)); } for (const r of rivers) addRing(r, false); return segs.filter(s => near([Math.min(s[0],s[2]), Math.min(s[1],s[3]), Math.max(s[0],s[2]), Math.max(s[1],s[3])])); };
    const dist = (px, py, S) => { let best = Infinity; for (const [ax, ay, bx, by] of S) { const dx = bx-ax, dy = by-ay, L = dx*dx+dy*dy; const t = L ? Math.max(0, Math.min(1, ((px-ax)*dx + (py-ay)*dy) / L)) : 0; const qx = ax + t*dx - px, qy = ay + t*dy - py; const d = qx*qx + qy*qy; if (d < best) best = d; } return Math.sqrt(best); };
    const pts = [];
    const take = (r, closed) => { const n = r.length / 2; for (let i = 0; i < n; i++) { const x = r[i*2], y = r[i*2+1]; if (x < 0.02 || y < 0.02 || x > ch.W - 0.02 || y > ch.H - 0.02) continue; pts.push([x / k + R[0], y / k + R[1]]); } };
    for (const l of ch.geom.lands) { take(l.outer); l.holes.forEach(h => take(h)); } for (const r of ch.geom.rivers) take(r);
    const switchScale = Math.max(view.cam.w / (R[2]-R[0]), view.cam.h / (R[3]-R[1]));
    const lod = view.lod; const bandAtSwitch = lod.bands.findLastIndex(b => switchScale / lod.s0 >= b.minZoom);
    const full = bandSegs(w.lands, w.rivers).slice();
    const fullD = pts.map(([x, y]) => dist(x, y, full));
    const b = lod.bands[bandAtSwitch]; const bandS = bandSegs(b.lands.map(l => ({ ...l, bbox: l.bbox })), b.rivers).slice();
    const bandD = pts.map(([x, y]) => dist(x, y, bandS));
    const b3 = lod.bands[3]; const b3S = bandSegs(b3.lands, b3.rivers).slice(); const b3D = pts.map(([x, y]) => dist(x, y, b3S));
    const st = (a) => { const s = [...a].sort((p, q) => p - q); return { mean: a.reduce((p, q) => p + q, 0) / a.length, p95: s[Math.floor(s.length * .95)], max: s[s.length - 1] }; };
    const px = (o) => Object.fromEntries(Object.entries(o).map(([kk, v]) => [kk, +(v * switchScale).toFixed(4)]));
    return { points: pts.length, switchZoom: switchScale / lod.s0, bandAtSwitch, childLoadMs: ch.loadMs,
      vsFullParentUnits: st(fullD), vsFullPxAtSwitch: px(st(fullD)), vsVisibleBandPxAtSwitch: px(st(bandD)), ifSwitchedInBand3Px: px(st(b3D)) };`);
  console.log("offset", JSON.stringify(out.offset));

  // 3. pixel alignment at the switch camera: parent-only frame vs child-only frame (outlines only)
  const pix = await c.eval(`
    const { view, lm } = window.__q3; const ch = lm.children[0]; const R = ch.rect, cam = view.cam, r = view.r;
    const s = Math.max(cam.w / (R[2]-R[0]), cam.h / (R[3]-R[1])) * 1.0005;
    cam.scale = s; cam.ox = (R[0]+R[2])/2 - cam.w/2/s; cam.oy = (R[1]+R[3])/2 - cam.h/2/s;
    lm.outlinesOnly = true; view.drawNow(performance.now());
    const grab = async () => { r.app.renderer.render(r.app.stage); return await r.readPixels(); };
    ch.c.visible = false; r.world.visible = true; r.setMarkersVisible(false); const A = await grab();
    ch.c.visible = true; r.world.visible = false; const B = await grab();
    let diff = 0; const D = new Uint8ClampedArray(A.data.length);
    for (let i = 0; i < A.data.length; i += 4) { const d = Math.abs(A.data[i]-B.data[i]) + Math.abs(A.data[i+1]-B.data[i+1]) + Math.abs(A.data[i+2]-B.data[i+2]); if (d > 60) { diff++; D[i] = 255; D[i+3] = 255; } else { D[i] = D[i+1] = D[i+2] = 255; D[i+3] = 255; } }
    const enc = (img) => { const cv = document.createElement('canvas'); cv.width = A.w; cv.height = A.h; cv.getContext('2d').putImageData(new ImageData(img, A.w, A.h), 0, 0); return cv.toDataURL('image/png').split(',')[1]; };
    lm.outlinesOnly = false;
    return { w: A.w, h: A.h, differing: diff, fraction: diff / (A.w * A.h), a: enc(A.data), b: enc(B.data), d: enc(D) };`);
  png("q3-switch-parent.png", pix.a); png("q3-switch-child.png", pix.b); png("q3-switch-diff.png", pix.d);
  out.pixels = { w: pix.w, h: pix.h, differing: pix.differing, fraction: pix.fraction };
  console.log("pixels", JSON.stringify(out.pixels));

  // 4. Ctrl outlines at the overview
  await c.eval(`const { view } = window.__q3; view.cam.fit(0, 0, view.world.width, view.world.height); view.invalidate();`);
  await new Promise((r) => setTimeout(r, 300));
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17, modifiers: 2 });
  await new Promise((r) => setTimeout(r, 300));
  out.ctrl = await c.eval("return { overlayOn: window.__q3.view.overlayOn, rects: window.__q3.view.overlayRects?.length ?? 0 }");
  png("q3-ctrl-outlines.png", (await c.send("Page.captureScreenshot", { format: "png" })).data);
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17 });
  await new Promise((r) => setTimeout(r, 300));
  out.ctrl.afterRelease = await c.eval("return window.__q3.view.overlayRects?.length ?? 0");
  console.log("ctrl", JSON.stringify(out.ctrl));

  // 5. frame times through the switch, both modes, fresh window each (child not yet loaded)
  out.zoom = {};
  for (const mode of ["switch", "crossfade"]) {
    await c.reload();
    const r = await c.eval(`
      const { view, lm } = await zyxSpike.linked("${mode}"); window.__q3 = { view, lm };
      if (view.prewarmDone) await view.prewarmDone;
      const ch = lm.children[0]; const R = ch.rect, cam = view.cam;
      const cx = (R[0]+R[2])/2, cy = (R[1]+R[3])/2;
      cam.fit(0, 0, view.world.width, view.world.height); cam.ox = cx - cam.w/2/cam.scale; cam.oy = cy - cam.h/2/cam.scale;
      const s0 = cam.scale, sEnd = Math.max(cam.w/(R[2]-R[0]), cam.h/(R[3]-R[1])) * 1.8;
      const N = 360, f = Math.pow(sEnd / s0, 1 / N);
      const rec = { dt: [], active: [], alpha: [], zoom: [] }; view.benchRunning = true;
      await new Promise((res) => { let i = 0, last = 0; const tick = (now) => {
        if (last) rec.dt.push(now - last); last = now;
        cam.zoomAt(i < N ? f : 1 / f, cam.w / 2, cam.h / 2);
        view.drawNow(now); rec.active.push(lm.active ? 1 : 0); rec.alpha.push(+lm.alpha.toFixed(3)); rec.zoom.push(cam.scale / view.s0);
        if (++i < 2 * N) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
      view.benchRunning = false;
      return { ...rec, log: lm.log.map(e => e.ev), loadMs: ch.loadMs };`);
    const sw = []; for (let i = 1; i < r.active.length; i++) if (r.active[i] !== r.active[i - 1]) sw.push(i);
    const near = new Set(); for (const i of sw) for (let k = i - 2; k <= i + 2; k++) near.add(k);
    const fadeIdx = r.alpha.map((a, i) => (a > 0 && a < 1 ? i : -1)).filter((i) => i >= 0);
    out.zoom[mode] = { all: stats(r.dt), switchFrames: sw, aroundSwitch: stats([...near].filter((i) => i >= 0 && i < r.dt.length).map((i) => r.dt[i])), duringFade: stats(fadeIdx.map((i) => r.dt[i]).filter((x) => x !== undefined)), slow: r.dt.map((d, i) => [d, i]).filter(([d]) => d > 20).map(([d, i]) => `#${i} ${d.toFixed(0)}ms z=${r.zoom[i]?.toFixed(1)} active=${r.active[i]} a=${r.alpha[i]}`), log: r.log, loadMs: r.loadMs };
    console.log(mode, JSON.stringify(out.zoom[mode]));
    // screenshots just before and after the switch, normal rendering
    if (mode === "switch") for (const [name, k] of [["q3-before-switch.png", 0.97], ["q3-after-switch.png", 1.03]]) {
      await c.eval(`const { view } = window.__q3; const R = window.__q3.lm.children[0].rect, cam = view.cam; const s = Math.max(cam.w/(R[2]-R[0]), cam.h/(R[3]-R[1])) * ${k}; cam.scale = s; cam.ox = (R[0]+R[2])/2 - cam.w/2/s; cam.oy = (R[1]+R[3])/2 - cam.h/2/s; view.invalidate();`);
      await new Promise((res) => setTimeout(res, 400));
      png(name, (await c.send("Page.captureScreenshot", { format: "png" })).data);
    }
  }
} finally {
  fs.writeFileSync(path.join(DATA, "q3-linked.json"), JSON.stringify(out, null, 1));
  c.close(); c.proc.kill(); await killSandbox();
}
