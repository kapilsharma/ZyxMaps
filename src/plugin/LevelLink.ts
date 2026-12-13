// Drill-down between levels (M4, ADR 0001, Z1 and Z3). The view shows one active map; this class keeps
// its neighbours drawn with it on their own canvases: the parent behind it, and the child the view is
// zooming into. The deeper level's canvas is always on top, and each canvas is transparent outside its
// own map, so the parent shows around a child. A neighbour's camera is derived from the active one, so
// outlines line up. When a child fills the view, the view switches to it; zooming out of a child below
// 90 % switches back to the parent (hysteresis). A switch hands the renderers over: nothing is rebuilt.
// Renderers of maps not needed right now stay in a small pool (up to three), so going back up or down
// again does not build a world's geometry a second time.
import type { MapModel } from "../engine/model/map.ts";
import type { Camera } from "../renderer/camera.ts";
import { PixiRenderer } from "../renderer/pixi.ts";
import { LOAD_AT, SWITCH_IN, SWITCH_OUT, childCamera, coverage, fade, filled, parentCamera, parentOpacity, type Area } from "../renderer/levels.ts";

export interface Neighbour { role: "child" | "parent"; path: string; renderer: PixiRenderer; model: MapModel; area: Area; k: number; }
interface Loaded { path: string; renderer: PixiRenderer; model: MapModel; used: number; }

export interface LevelHost {
  readonly mapEl: HTMLElement; readonly cam: Camera; readonly renderer: PixiRenderer | null; readonly model: MapModel | null; readonly path: string | null;
  /** The vault path of a map link from the active map, or null. */
  resolve(link: string): string | null;
  /** The map at a path as it is shown: the file's features with its generated content. */
  load(path: string): Promise<MapModel | null>;
  /** Make `path` the active map, drawn by `renderer` with `cam`; the current map becomes a neighbour. */
  switchTo(path: string, renderer: PixiRenderer, model: MapModel, cam: Camera, neighbour: Neighbour): void;
  size(): { w: number; h: number };
  redraw(): void;
}

const POOL = 3;

/** A neighbour map fades in and out each frame as the view zooms, so its opacity is set here, not in styles.css. */
function fadeTo(el: HTMLElement, opacity: number) { el.setCssStyles({ opacity: String(opacity) }); }

export class LevelLink {
  /** The parent behind the active map, and the child it is zooming into. */
  parent: Neighbour | null = null;
  child: Neighbour | null = null;
  private pool = new Map<string, Loaded>();
  private loading = new Set<string>();
  private failed = new Set<string>();
  private switching = false;
  /** Timings for the bench harness: how long the last neighbour took to load and build. */
  lastLoad: { path: string; ms: number; buildMs: number } | null = null;
  private host: LevelHost;
  constructor(host: LevelHost) { this.host = host; }

  /** The neighbour most in view (for the bench harness). */
  get neighbour(): Neighbour | null { return this.child ?? this.parent; }

  /** After a switch: the old active map becomes a neighbour; the new active map's renderer leaves the pool. */
  adopt(n: Neighbour, activePath: string) {
    this.pool.delete(activePath);
    this.pool.set(n.path, { path: n.path, renderer: n.renderer, model: n.model, used: performance.now() });
    this.parent = n.role === "parent" ? n : null; this.child = n.role === "child" ? n : null;
    for (const l of this.pool.values()) if (l.path !== n.path) this.hide(l.path); // a grandparent, say: hidden until slotted again
    this.switching = false; this.trim();
  }

  /** Another file opened normally: let everything go. */
  private epoch = 0;
  dispose() {
    this.epoch++; // loads still on their way are dropped
    for (const l of this.pool.values()) l.renderer.destroy();
    this.pool.clear(); this.parent = null; this.child = null; this.loading.clear(); this.switching = false;
    const c = this.host.renderer?.canvas; if (c) c.setCssStyles({ opacity: "" });
  }

  resize(w: number, h: number) { for (const l of this.pool.values()) l.renderer.resize(w, h); }

  private trim() { // keep the pool small: drop the least recently used renderers that are not in a slot
    const inUse = new Set([this.parent?.path, this.child?.path]);
    const spare = [...this.pool.values()].filter((l) => !inUse.has(l.path)).sort((a, b) => a.used - b.used);
    while (this.pool.size > POOL && spare.length) { const l = spare.shift()!; l.renderer.destroy(); this.pool.delete(l.path); }
  }

  private hide(path: string) { const l = this.pool.get(path); if (l) fadeTo(l.renderer.canvas, 0); }

  /** Called after each draw of the active map: load, draw and fade the neighbours, and switch when it is time. */
  frame(now: number) {
    const main = this.host.renderer, m = this.host.model, here = this.host.path; if (!main || !m || !here || this.switching) return;
    const cam = this.host.cam;
    // the child the view is zooming into: the sub-map that fills the most of it, from 30 %
    let want: { path: string; area: Area } | null = null, bf = LOAD_AT;
    for (const s of m.submaps) {
      const f = filled(cam, s.area); if (f < bf) continue;
      const p = this.host.resolve(s.map); if (!p || this.failed.has(p) || p === here) continue;
      bf = f; want = { path: p, area: s.area };
    }
    if (this.child && this.child.path !== want?.path) { this.hide(this.child.path); this.child = null; }
    if (want && !this.child) this.child = this.slot(want.path, "child", want.area, m);
    // the parent behind the active map
    const parentPath = m.parent && m.area ? this.host.resolve(m.parent) : null;
    if (this.parent && this.parent.path !== parentPath) { this.hide(this.parent.path); this.parent = null; }
    if (parentPath && !this.parent && !this.failed.has(parentPath)) this.parent = this.slot(parentPath, "parent", m.area!, m);

    const self = this.parent ? filled(cam, [0, 0, m.width, m.height]) : 1;
    const aSelf = this.parent ? fade(self) : 1;
    const aChild = this.child ? fade(filled(cam, this.child.area)) : 0;
    main.canvas.setCssStyles({ opacity: aSelf === 1 && aChild === 0 ? "" : String(aSelf * parentOpacity(aChild)) });
    if (this.parent) {
      const p = this.parent; p.renderer.canvas.setCssStyles({ opacity: String(parentOpacity(aSelf)) });
      const pc = parentCamera(cam, p.area, p.k);
      if (coverage(cam, [0, 0, m.width, m.height]) < 0.999) p.renderer.draw(pc, now); // seen around the active map
      if (self < SWITCH_OUT) { this.switching = true; this.host.switchTo(p.path, p.renderer, p.model, pc, { role: "child", path: here, renderer: main, model: m, area: p.area, k: p.k }); return; }
    }
    if (this.child) {
      const c = this.child; c.renderer.canvas.setCssStyles({ opacity: String(aChild) });
      const cc = childCamera(cam, c.area, c.k);
      if (aChild > 0) c.renderer.draw(cc, now);
      if (filled(cam, c.area) >= SWITCH_IN) { this.switching = true; this.host.switchTo(c.path, c.renderer, c.model, cc, { role: "parent", path: here, renderer: main, model: m, area: c.area, k: c.k }); }
    }
  }

  /** A neighbour from the pool, or null while it loads. */
  private slot(path: string, role: "child" | "parent", area: Area, active: MapModel): Neighbour | null {
    const l = this.pool.get(path);
    if (l) { l.used = performance.now(); return this.neighbourOf(l, role, area, active); }
    if (!this.loading.has(path)) void this.load(path, role, area);
    return null;
  }
  private neighbourOf(l: Loaded, role: "child" | "parent", area: Area, active: MapModel): Neighbour {
    const k = role === "child" ? l.model.width / area[2] : active.width / area[2];
    // the deeper level on top: a parent's canvas goes just below the active one, a child's just above
    const main = this.host.renderer!.canvas;
    if (role === "parent" && l.renderer.canvas.nextSibling !== main) this.host.mapEl.insertBefore(l.renderer.canvas, main);
    if (role === "child" && main.nextSibling !== l.renderer.canvas) main.after(l.renderer.canvas);
    return { role, path: l.path, renderer: l.renderer, model: l.model, area, k };
  }

  private async load(path: string, role: "child" | "parent", area: Area) {
    this.loading.add(path); const t0 = performance.now(); const epoch = this.epoch;
    // the work is spread over frames (load and merge, build, first draw), so no single frame pays for all of it
    const nextFrame = () => new Promise<void>((res) => window.requestAnimationFrame(() => res()));
    try { await this.build(path, role, area, epoch, t0, nextFrame); } finally { if (epoch === this.epoch) this.loading.delete(path); } // until it is in the pool, or failed
  }

  private async build(path: string, role: "child" | "parent", area: Area, epoch: number, t0: number, nextFrame: () => Promise<void>) {
    const model = await this.host.load(path);
    if (epoch !== this.epoch) return;
    if (!model || !this.host.renderer || !this.host.model) { this.failed.add(path); return; }
    const { w: W, h: H } = this.host.size(); const r = new PixiRenderer();
    try { await r.mount(this.host.mapEl, W, H); } catch { this.failed.add(path); return; }
    r.canvas.addClass("zyx-maps-neighbour"); fadeTo(r.canvas, 0); // drawn under or over the active map, hidden until its fade starts
    await nextFrame(); if (epoch !== this.epoch || !this.host.model) { r.destroy(); return; }
    const tb = performance.now();
    r.setFitScale(Math.min(W / model.width, H / model.height)); r.setModel(model);
    await nextFrame(); if (epoch !== this.epoch || !this.host.model) { r.destroy(); return; }
    const l: Loaded = { path, renderer: r, model, used: performance.now() };
    this.pool.set(path, l);
    // drawn once while still hidden, so its first visible frame does not pay for building labels
    const n = this.neighbourOf(l, role, area, this.host.model);
    r.draw(role === "child" ? childCamera(this.host.cam, area, n.k) : parentCamera(this.host.cam, area, n.k), performance.now());
    this.lastLoad = { path, ms: performance.now() - t0, buildMs: performance.now() - tb };
    this.trim();
    this.host.redraw();
  }
}
