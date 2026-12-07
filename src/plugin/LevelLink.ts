// Drill-down between levels (M4, ADR 0001, Z1 and Z3). The view shows one active map; this class keeps
// one neighbour drawn with it on a second canvas: the child the view is zooming into, or the parent
// behind the active child. The deeper level's canvas is always on top, and each canvas is transparent
// outside its own map, so the parent shows around a child. The neighbour's camera is derived from the
// active one, so outlines line up. When the child fills the view, the view switches to it; zooming out of
// a child below 90 % switches back (hysteresis). A switch hands both renderers over: nothing is rebuilt.
import type { MapModel } from "../engine/model/map.ts";
import type { Camera } from "../renderer/camera.ts";
import { PixiRenderer } from "../renderer/pixi.ts";
import { LOAD_AT, SWITCH_IN, SWITCH_OUT, childCamera, coverage, fade, filled, parentCamera, parentOpacity, type Area } from "../renderer/levels.ts";

export interface Neighbour { role: "child" | "parent"; path: string; renderer: PixiRenderer; model: MapModel; area: Area; k: number; }

export interface LevelHost {
  readonly mapEl: HTMLElement; readonly cam: Camera; readonly renderer: PixiRenderer | null; readonly model: MapModel | null; readonly path: string | null;
  /** The vault path of a map link from the active map, or null. */
  resolve(link: string): string | null;
  /** The map at a path as it is shown: the file's features with its generated content. */
  load(path: string): Promise<MapModel | null>;
  /** Make `path` the active map, drawn by `renderer` with `cam`; the current map becomes the neighbour. */
  switchTo(path: string, renderer: PixiRenderer, model: MapModel, cam: Camera, neighbour: Neighbour): void;
  size(): { w: number; h: number };
  redraw(): void;
}

export class LevelLink {
  neighbour: Neighbour | null = null;
  private loading: string | null = null;
  private failed = new Set<string>();
  private switching = false;
  /** Timings for the bench harness: how long the last neighbour took to load and build. */
  lastLoad: { path: string; ms: number; buildMs: number } | null = null;
  private host: LevelHost;
  constructor(host: LevelHost) { this.host = host; }

  /** After a switch: the old active map is now the neighbour. */
  adopt(n: Neighbour) { this.neighbour = n; this.loading = null; this.switching = false; } // the old neighbour's renderer is now the main one: not destroyed

  dispose() {
    if (this.neighbour) { this.neighbour.renderer.destroy(); this.neighbour = null; }
    this.loading = null; this.switching = false;
    const c = this.host.renderer?.canvas; if (c) c.style.opacity = "";
  }

  resize(w: number, h: number) { this.neighbour?.renderer.resize(w, h); }

  /** The neighbour that should be there for the current camera: a child filling 30 % or more, else the parent. */
  private wanted(): { role: "child" | "parent"; path: string; area: Area } | null {
    const m = this.host.model; if (!m) return null;
    let best: { role: "child"; path: string; area: Area } | null = null, bf = LOAD_AT;
    for (const s of m.submaps) {
      const f = filled(this.host.cam, s.area); if (f < bf) continue;
      const p = this.host.resolve(s.map); if (!p || this.failed.has(p)) continue;
      bf = f; best = { role: "child", path: p, area: s.area };
    }
    if (best) return best;
    if (m.parent && m.area) { const p = this.host.resolve(m.parent); if (p && !this.failed.has(p)) return { role: "parent", path: p, area: m.area }; }
    return null;
  }

  /** Called after each draw of the active map: load, draw and fade the neighbour, and switch when it is time. */
  frame(now: number) {
    const main = this.host.renderer, m = this.host.model; if (!main || !m || this.switching) return;
    const w = this.wanted();
    if (w && (this.neighbour?.path !== w.path || this.neighbour.role !== w.role) && this.loading !== w.path) void this.load(w);
    if (!w && this.neighbour?.role === "child") this.dispose(); // zoomed away from it
    const n = this.neighbour;
    if (!n || (w && (n.path !== w.path || n.role !== w.role))) { main.canvas.style.opacity = ""; return; }
    if (n.role === "child") {
      const f = filled(this.host.cam, n.area), a = fade(f);
      n.renderer.canvas.style.opacity = String(a); main.canvas.style.opacity = String(parentOpacity(a));
      const cc = childCamera(this.host.cam, n.area, n.k);
      if (a > 0) n.renderer.draw(cc, now);
      if (f >= SWITCH_IN) { this.switching = true; this.host.switchTo(n.path, n.renderer, n.model, cc, { role: "parent", path: this.host.path!, renderer: main, model: m, area: n.area, k: n.k }); }
    } else {
      const f = filled(this.host.cam, [0, 0, m.width, m.height]), a = fade(f);
      main.canvas.style.opacity = String(a); n.renderer.canvas.style.opacity = String(parentOpacity(a));
      const pc = parentCamera(this.host.cam, n.area, n.k);
      if (coverage(this.host.cam, [0, 0, m.width, m.height]) < 0.999) n.renderer.draw(pc, now); // seen around the child
      if (f < SWITCH_OUT) { this.switching = true; this.host.switchTo(n.path, n.renderer, n.model, pc, { role: "child", path: this.host.path!, renderer: main, model: m, area: n.area, k: n.k }); }
    }
  }

  private async load(w: { role: "child" | "parent"; path: string; area: Area }) {
    this.loading = w.path; const t0 = performance.now();
    const model = await this.host.load(w.path);
    if (this.loading !== w.path) return;
    this.loading = null;
    if (!model || !this.host.renderer || !this.host.model) { this.failed.add(w.path); return; }
    const { w: W, h: H } = this.host.size(); const r = new PixiRenderer();
    try { await r.mount(this.host.mapEl, W, H); } catch { this.failed.add(w.path); return; }
    const main = this.host.renderer.canvas;
    if (w.role === "parent") this.host.mapEl.insertBefore(r.canvas, main); else main.after(r.canvas); // the deeper level on top
    r.canvas.style.pointerEvents = "none"; r.canvas.style.opacity = "0";
    const tb = performance.now();
    r.setFitScale(Math.min(W / model.width, H / model.height)); r.setModel(model);
    const k = w.role === "child" ? model.width / w.area[2] : this.host.model.width / w.area[2];
    if (this.neighbour) this.neighbour.renderer.destroy();
    this.neighbour = { role: w.role, path: w.path, renderer: r, model, area: w.area, k };
    this.lastLoad = { path: w.path, ms: performance.now() - t0, buildMs: performance.now() - tb };
    this.host.redraw();
  }
}

