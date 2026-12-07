// Finding and moving between levels (M4, ADR 0001): the breadcrumb of the path from the world down (Z4),
// the outlines of every sub-map while Ctrl or Cmd is held, with a click to open one (Z5, Z3), and going
// up a level. Opening and going up are camera animations: the drill-down (LevelLink) does the switch,
// so they look the same as zooming by hand.
import type { MapModel } from "../engine/model/map.ts";
import type { Camera } from "../renderer/camera.ts";
import type { Area } from "../renderer/levels.ts";

export interface NavHost {
  readonly mapEl: HTMLElement; readonly cam: Camera; readonly model: MapModel | null; readonly path: string | null;
  resolve(link: string, from?: string): string | null;
  /** A map's frontmatter: its name and parent link. */
  head(path: string): Promise<{ name: string; parent?: string } | null>;
  open(path: string): void;
  redraw(): void;
  isActive(): boolean;
}

type Anim =
  | { kind: "fly"; t0: number; ms: number; s0: number; s1: number; c0: [number, number]; c1: [number, number] }
  | { kind: "zoom"; t0: number; ms: number; last: number; factor: number };

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export class LevelNav {
  private host: NavHost;
  private outlinesEl: HTMLElement;
  private crumbsEl: HTMLElement;
  private anim: Anim | null = null;
  private names = new Map<string, string>();
  showing = false;
  constructor(host: NavHost, register: (el: Window | HTMLElement, type: string, fn: (e: never) => void) => void) {
    this.host = host;
    this.outlinesEl = host.mapEl.createDiv({ cls: "zyx-maps-submaps" }); this.outlinesEl.toggle(false);
    this.crumbsEl = host.mapEl.createDiv({ cls: "zyx-maps-crumbs" }); this.crumbsEl.toggle(false);
    const mod = (e: KeyboardEvent) => e.key === "Control" || e.key === "Meta";
    register(window, "keydown", (e: KeyboardEvent) => { if (mod(e) && this.host.isActive()) this.show(true); });
    register(window, "keyup", (e: KeyboardEvent) => { if (mod(e)) this.show(false); });
    register(window, "blur", () => this.show(false));
    register(host.mapEl, "pointerdown", (e: PointerEvent) => { if (!(e.target as HTMLElement).closest(".zyx-maps-submap-outline")) this.anim = null; });
    register(host.mapEl, "wheel", () => { this.anim = null; });
  }

  // ---- outlines (Z5) and opening a sub-map (Z3)

  /** Show or hide the outline of every sub-map of the active map. */
  show(on: boolean) {
    if (on === this.showing) return; this.showing = on; this.outlinesEl.empty(); this.outlinesEl.toggle(on);
    if (!on) return;
    for (const s of this.host.model?.submaps ?? []) {
      const path = this.host.resolve(s.map);
      const el = this.outlinesEl.createDiv({ cls: "zyx-maps-submap-outline" + (path ? "" : " is-missing") });
      el.dataset.area = s.area.join(" ");
      const label = el.createSpan({ cls: "zyx-maps-submap-label", text: this.names.get(path ?? "") ?? s.map.split("/").pop()! });
      if (path && !this.names.has(path)) void this.host.head(path).then((h) => { if (h) { this.names.set(path, h.name); label.setText(h.name); } });
      if (!path) label.setText(`${s.map} (missing)`);
      el.title = path ? `Open ${path}` : `No map ${s.map} in this project`;
      el.onclick = (e) => { e.stopPropagation(); this.show(false); if (path) this.flyInto(s.area); };
    }
    this.place();
  }

  /** Keep the outlines on their areas (called every frame while shown). */
  place() {
    if (!this.showing) return; const cam = this.host.cam;
    for (const el of Array.from(this.outlinesEl.children) as HTMLElement[]) {
      const [x, y, w, h] = (el.dataset.area ?? "0 0 0 0").split(" ").map(Number);
      const [sx, sy] = cam.toScreen(x, y);
      el.style.left = `${sx}px`; el.style.top = `${sy}px`; el.style.width = `${w * cam.scale}px`; el.style.height = `${h * cam.scale}px`;
    }
  }

  /** Fly the camera onto a sub-map's area: when it fills the view, the drill-down opens the sub-map. */
  flyInto(area: Area, ms = 650) {
    const cam = this.host.cam;
    const s1 = Math.min(cam.w / area[2], cam.h / area[3]);
    const [cx, cy] = cam.toWorld(cam.w / 2, cam.h / 2);
    this.anim = { kind: "fly", t0: performance.now(), ms, s0: cam.scale, s1, c0: [cx, cy], c1: [area[0] + area[2] / 2, area[1] + area[3] / 2] };
    this.host.redraw();
  }

  /** Zoom out around the centre until the parent takes over (going up a level). */
  up(ms = 700) {
    if (!this.host.model?.parent) return false;
    this.anim = { kind: "zoom", t0: performance.now(), ms, last: performance.now(), factor: 0.1 };
    this.host.redraw(); return true;
  }

  /** Advance the animation; true while it runs. Survives a switch of level: "zoom" works in screen terms. */
  step(now: number): boolean {
    const a = this.anim; if (!a) return false; const cam = this.host.cam;
    const t = Math.min(1, (now - a.t0) / a.ms);
    if (a.kind === "fly") {
      const e = ease(t); const s = a.s0 * Math.pow(a.s1 / a.s0, e);
      const cx = a.c0[0] + (a.c1[0] - a.c0[0]) * e, cy = a.c0[1] + (a.c1[1] - a.c0[1]) * e;
      cam.scale = s; cam.ox = cx - cam.w / 2 / s; cam.oy = cy - cam.h / 2 / s;
    } else {
      const f = Math.pow(a.factor, (Math.min(now, a.t0 + a.ms) - a.last) / a.ms); a.last = now;
      cam.zoomAt(f, cam.w / 2, cam.h / 2);
    }
    if (t >= 1) this.anim = null;
    return true;
  }
  get animating() { return this.anim !== null; }

  // ---- breadcrumb (Z4)

  /** The path from the top map down to the active one, as links. Rebuilt when another map opens. */
  async updateCrumbs() {
    const here = this.host.path, m = this.host.model; this.crumbsEl.empty();
    if (!here || !m?.parent) { this.crumbsEl.toggle(false); return; }
    const chain: { path: string; name: string }[] = [{ path: here, name: m.name }];
    let link: string | undefined = m.parent, from = here;
    for (let i = 0; i < 8 && link; i++) {
      const p = this.host.resolve(link, from); if (!p || chain.some((c) => c.path === p)) break;
      const h = await this.host.head(p); if (!h) break;
      chain.unshift({ path: p, name: h.name }); link = h.parent; from = p;
    }
    if (this.host.path !== here) return; // another map opened meanwhile
    this.crumbsEl.empty(); this.crumbsEl.toggle(true);
    chain.forEach((c, i) => {
      if (i) this.crumbsEl.createSpan({ cls: "zyx-maps-crumb-sep", text: "›" });
      const last = i === chain.length - 1;
      const el = this.crumbsEl.createSpan({ cls: "zyx-maps-crumb" + (last ? " is-current" : ""), text: c.name });
      if (!last) { el.title = `Go up to ${c.name}`; el.onclick = () => { if (i === chain.length - 2) this.up(); else this.host.open(c.path); }; }
    });
  }
}
