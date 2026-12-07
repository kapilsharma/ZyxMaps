import { ItemView, WorkspaceLeaf } from "obsidian";
import { Camera, ZoomInput } from "./camera.ts";
import type { World } from "../world/synth.ts";
import { buildLod, bandFor, LodData, TierFader } from "../world/lod.ts";
import type { MapRenderer, DrawState } from "./renderers/types.ts";
import { CanvasRenderer } from "./renderers/canvas.ts";
import { SvgRenderer } from "./renderers/svg.ts";
import { PixiRenderer } from "./renderers/pixi.ts";

export const VIEW_TYPE = "zyx-maps-spike";
export type RendererName = "svg" | "svg-static" | "canvas" | "pixi";

export interface ViewHost { getWorld(): World; }

export function makeRenderer(n: RendererName): MapRenderer {
  if (n === "svg") return new SvgRenderer("screen");
  if (n === "svg-static") return new SvgRenderer("static");
  if (n === "canvas") return new CanvasRenderer();
  return new PixiRenderer();
}

export class MapView extends ItemView {
  rendererName: RendererName = "pixi"; lodOn = false;
  cam = new Camera(); r: MapRenderer | null = null; world!: World; lod: LodData | null = null;
  fader: TierFader | null = null; s0 = 1;
  host!: HTMLElement; hud!: HTMLElement;
  private zoom!: ZoomInput; private dirty = true; private raf = 0; private benchRunning = false;
  /** Hooks for the linked-map experiment (Q3). */
  hooks: { beforeDraw?: (st: DrawState) => void; afterDraw?: () => void; onKey?: (down: boolean, e: KeyboardEvent) => void; onSelect?: (r: [number, number, number, number]) => void } = {};
  overlayOn = false; overlayRects: [number, number, number, number][] | null = null;
  timings: Record<string, number> = {}; prewarmDone: Promise<number[]> | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: ViewHost) { super(leaf); }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return `Zyx spike (${this.rendererName}${this.lodOn ? "+lod" : ""})`; }

  async onOpen() {
    this.contentEl.addClass("zyx-spike-view");
    this.host = this.contentEl.createDiv("zyx-spike-host");
    this.hud = this.contentEl.createDiv("zyx-spike-hud");
  }
  async onClose() { cancelAnimationFrame(this.raf); this.r?.destroy(); }

  size() { const b = this.host.getBoundingClientRect(); return { w: Math.max(100, Math.round(b.width)), h: Math.max(100, Math.round(b.height)) }; }

  /** Mount a renderer. Returns timings (ms). */
  async mount(name: RendererName, lodOn: boolean) {
    cancelAnimationFrame(this.raf); this.r?.destroy(); this.r = null;
    this.rendererName = name; this.lodOn = lodOn;
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    this.world = this.plugin.getWorld();
    const { w, h } = this.size();
    this.cam.w = w; this.cam.h = h; this.cam.fit(0, 0, this.world.width, this.world.height); this.s0 = this.cam.scale;
    const t0 = performance.now();
    this.lod = lodOn ? buildLod(this.world, this.s0) : null;
    const t1 = performance.now();
    this.fader = this.lod ? new TierFader(this.lod.tierZoom) : null;
    const r = makeRenderer(name);
    await r.init(this.host, this.world, this.lod, w, h);
    const t2 = performance.now();
    this.r = r;
    this.drawNow(performance.now());
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const t3 = performance.now();
    this.timings = { lodBuildMs: t1 - t0, initMs: t2 - t1, firstRenderMs: t3 - t1, viewW: w, viewH: h, dpr: window.devicePixelRatio };
    this.bindInput();
    this.loop();
    const pw = (r as { prewarm?: () => Promise<number[]> }).prewarm;
    if (lodOn && pw) this.prewarmDone = pw.call(r).then((ms) => { this.timings.prewarmMs = ms.reduce((a, b) => a + b, 0); this.timings.prewarmBandsMs = ms as unknown as number; return ms; });
    return this.timings;
  }

  private bound = false;
  private bindInput() {
    if (this.bound) return; this.bound = true;
    this.zoom = new ZoomInput(this.cam, () => (this.dirty = true));
    const el = this.host;
    this.registerDomEvent(el, "wheel", (e: WheelEvent) => { if (!this.benchRunning) this.zoom.wheel(e, el.getBoundingClientRect()); }, { passive: false } as AddEventListenerOptions);
    let drag: { x: number; y: number; sel: boolean; box?: HTMLElement } | null = null;
    this.registerDomEvent(el, "pointerdown", (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId); const b = el.getBoundingClientRect();
      drag = { x: e.clientX - b.left, y: e.clientY - b.top, sel: e.shiftKey };
      if (drag.sel) { drag.box = this.contentEl.createDiv("zyx-spike-sel"); }
    });
    this.registerDomEvent(el, "pointermove", (e: PointerEvent) => {
      if (!drag) return; const b = el.getBoundingClientRect(); const x = e.clientX - b.left, y = e.clientY - b.top;
      if (drag.sel && drag.box) { Object.assign(drag.box.style, { left: Math.min(x, drag.x) + "px", top: Math.min(y, drag.y) + "px", width: Math.abs(x - drag.x) + "px", height: Math.abs(y - drag.y) + "px" }); return; }
      this.cam.panBy(e.movementX, e.movementY); this.dirty = true;
    });
    this.registerDomEvent(el, "pointerup", (e: PointerEvent) => {
      if (drag?.sel) {
        drag.box?.remove(); const b = el.getBoundingClientRect();
        const [ax, ay] = this.cam.toWorld(drag.x, drag.y), [bx, by] = this.cam.toWorld(e.clientX - b.left, e.clientY - b.top);
        if (Math.abs(bx - ax) > 1 && Math.abs(by - ay) > 1) this.hooks.onSelect?.([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]);
      }
      drag = null;
    });
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") { this.overlayOn = down; this.dirty = true; }
      this.hooks.onKey?.(down, e);
    };
    this.registerDomEvent(window, "keydown", key(true)); this.registerDomEvent(window, "keyup", key(false));
    this.registerDomEvent(window, "blur", () => { this.overlayOn = false; this.dirty = true; });
    this.registerEvent(this.app.workspace.on("resize", () => this.onResize()));
  }
  onResize() {
    if (!this.r) return; const { w, h } = this.size();
    if (w === this.cam.w && h === this.cam.h) return;
    this.cam.w = w; this.cam.h = h; this.r.resize(w, h); this.dirty = true;
  }

  state(now: number): DrawState {
    const st: DrawState = { now, band: 0, tierAlpha: [1, 1, 1, 1] };
    if (this.lod && this.fader) {
      st.band = bandFor(this.lod, this.cam.scale);
      if (this.fader.update(this.cam.scale / this.s0, now)) this.dirty = true;
      st.tierAlpha = this.fader.alpha;
    }
    return st;
  }
  drawNow(now: number): DrawState {
    const st = this.state(now);
    this.hooks.beforeDraw?.(st);
    if (this.overlayRects) st.overlay = { rects: this.overlayRects };
    this.r!.draw(this.cam, st);
    this.hooks.afterDraw?.();
    return st;
  }
  private frames = 0; private lastHud = 0;
  private loop = () => {
    this.raf = requestAnimationFrame((now) => {
      if (!this.benchRunning) {
        if (this.zoom.step()) this.dirty = true;
        if (this.dirty && this.r) { this.dirty = false; this.drawNow(now); this.frames++; }
        if (now - this.lastHud > 500) {
          this.hud.setText(`${this.rendererName}${this.lodOn ? "+lod" : ""}  zoom ${(this.cam.scale / this.s0).toFixed(2)}x  band ${this.lod ? bandFor(this.lod, this.cam.scale) : "-"}  ${this.extraHud()}`);
          this.lastHud = now;
        }
      }
      this.loop();
    });
  };
  extraHud = () => "";
  invalidate() { this.dirty = true; }

  /** Scripted zoom/pan path. Every frame: one camera step and one draw. */
  async bench(opts: { zoomTo?: number; frames?: number; focus?: [number, number] } = {}) {
    const zmax = opts.zoomTo ?? 64, N = opts.frames ?? 300;
    const cam = this.cam; const { w, h } = this.size();
    cam.w = w; cam.h = h; cam.fit(0, 0, this.world.width, this.world.height);
    const ax = w * 0.55, ay = h * 0.45; // "cursor"
    const f = opts.focus ?? focusPoint(this.world);
    cam.ox = f[0] - ax / cam.scale; cam.oy = f[1] - ay / cam.scale;
    const stepIn = Math.pow(zmax, 1 / N);
    type Step = (i: number) => void;
    const phases: [string, number, Step][] = [
      ["zoom-in", N, () => cam.zoomAt(stepIn, ax, ay)],
      ["pan-zoomed", Math.round(N * 0.6), (i) => cam.panBy(12 * Math.cos(i / 30), 12 * Math.sin(i / 30))],
      ["zoom-out", N, () => cam.zoomAt(1 / stepIn, ax, ay)],
      ["pan-overview", Math.round(N * 0.4), (i) => cam.panBy(12 * Math.cos(i / 20), 6 * Math.sin(i / 20))],
    ];
    this.benchRunning = true;
    const dt: number[] = [], draw: number[] = [], phase: string[] = [], band: number[] = [], zoom: number[] = [];
    // idle refresh interval
    const idle: number[] = [];
    await new Promise<void>((res) => { let last = 0, n = 0; const t = (now: number) => { if (last) idle.push(now - last); last = now; if (++n < 90) requestAnimationFrame(t); else res(); }; requestAnimationFrame(t); });
    await new Promise<void>((res) => {
      let p = 0, i = 0, last = 0;
      const tick = (now: number) => {
        if (last) dt.push(now - last); last = now;
        const [name, n, step] = phases[p];
        step(i);
        const t0 = performance.now(); const st = this.drawNow(now); draw.push(performance.now() - t0);
        phase.push(name); band.push(st.band); zoom.push(cam.scale / this.s0);
        if (++i >= n) { i = 0; p++; }
        if (p < phases.length) requestAnimationFrame(tick); else res();
      };
      requestAnimationFrame(tick);
    });
    // one more frame so the last draw is presented
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    this.benchRunning = false; this.dirty = true;
    return { idle, dt, draw, phase: phase.slice(1), band: band.slice(1), zoom: zoom.slice(1) };
  }
}

export function focusPoint(world: World): [number, number] {
  let big = world.lands[0]; for (const l of world.lands) if (l.outer.length > big.outer.length) big = l;
  const b = big.bbox; const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; const r = big.outer;
  let best = 0, bd = Infinity;
  for (let i = 0; i < r.length; i += 2) { const d = (r[i] - cx) ** 2 + (r[i + 1] - cy) ** 2; if (d < bd) { bd = d; best = i; } }
  return [r[best], r[best + 1]];
}
