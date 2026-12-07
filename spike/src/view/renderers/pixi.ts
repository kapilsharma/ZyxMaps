import { Application, BitmapFont, BitmapText, RenderTexture, Text, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { Camera } from "../camera.ts";
import type { World, Ring, Polyline } from "../../world/synth.ts";
import type { LodData } from "../../world/lod.ts";
import { COLORS, DrawState, MapRenderer, hex } from "./types.ts";
import { markerSprites } from "./canvas.ts";

export interface GeomSet { lands: { outer: Ring; holes: Ring[] }[]; rivers: Polyline[]; }

/** Builds a fill Graphics (land with lake holes), a coast stroke and a river stroke for one geometry set. */
export const PIXI_DEBUG: { noFill?: boolean; noCoast?: boolean; noRivers?: boolean; noMarkers?: boolean; noLabels?: boolean; noCut?: boolean; useCut?: boolean; noPixelLine?: boolean; labelMode?: "dynamic" | "installed" | "text" } = {};
(window as unknown as Record<string, unknown>).zyxPixiDebug = PIXI_DEBUG;
export function buildGeometry(g: GeomSet, alpha = 1): Container {
  const D = PIXI_DEBUG;
  const c = new Container();
  const fill = new Graphics(); const coast = new Graphics(); const riv = new Graphics();
  for (const l of g.lands) {
    if (!D.noFill) { fill.poly(Array.from(l.outer), true).fill({ color: hex(COLORS.land), alpha });
    if (D.useCut) for (const h of l.holes) fill.poly(Array.from(h), true).cut(); }
    coast.poly(Array.from(l.outer), true);
    for (const h of l.holes) coast.poly(Array.from(h), true);
  }
  // Lakes are painted over the land (painter's order), not cut as holes: Pixi's cut() made
  // slivers across the sea on these rings. Islands inside lakes would need a third pass.
  const lakes = new Graphics();
  if (!D.useCut && !D.noFill) for (const l of g.lands) for (const h of l.holes) lakes.poly(Array.from(h), true).fill({ color: hex(COLORS.sea), alpha });
  if (D.noCoast) coast.clear(); else coast.stroke({ width: 1, color: hex(COLORS.coast), pixelLine: !D.noPixelLine });
  for (const r of g.rivers) riv.poly(Array.from(r), false);
  if (D.noRivers) riv.clear(); else riv.stroke({ width: 1, color: hex(COLORS.river), pixelLine: !D.noPixelLine });
  c.addChild(fill, lakes, coast, riv);
  return c;
}

export class PixiRenderer implements MapRenderer {
  readonly name = "pixi";
  app!: Application;
  world!: Container;          // world-space content, scaled by the camera
  private bands: Container[] = [];
  private screen!: Container; // screen-space markers & labels
  private markers: { s: Sprite; x: number; y: number; tier: number }[] = [];
  private labels: { t: BitmapText | Text; x: number; y: number; tier: number }[] = [];
  private ov!: Graphics;
  private data!: World; private lod: LodData | null = null;
  private dpr = window.devicePixelRatio || 1;
  private host!: HTMLElement;

  async init(host: HTMLElement, world: World, lod: LodData | null, w: number, h: number) {
    this.host = host; this.data = world; this.lod = lod;
    this.app = new Application();
    await this.app.init({ preference: "webgl", width: w, height: h, antialias: true, resolution: this.dpr, autoDensity: true, autoStart: false, background: COLORS.sea, preserveDrawingBuffer: true });
    this.app.ticker.stop();
    host.appendChild(this.app.canvas);
    this.world = new Container(); this.app.stage.addChild(this.world);
    if (lod) this.bands = lod.bands.map((b) => buildGeometry(b));
    else this.bands = [buildGeometry(world)];
    for (const b of this.bands) { b.visible = false; this.world.addChild(b); }
    this.screen = new Container(); this.app.stage.addChild(this.screen);
    const tex = markerSprites(this.dpr).map((c) => Texture.from(c));
    for (const m of PIXI_DEBUG.noMarkers ? [] : world.markers) {
      const s = new Sprite(tex[m.kind]); s.anchor.set(0.5); s.scale.set(1 / this.dpr);
      this.screen.addChild(s); this.markers.push({ s, x: m.x, y: m.y, tier: m.tier });
    }
    const styles = [
      { fontFamily: "sans-serif", fontSize: 14, fontWeight: "bold" as const, fill: hex(COLORS.label), stroke: { color: hex(COLORS.halo), width: 3 } },
      { fontFamily: "sans-serif", fontSize: 12, fill: hex(COLORS.label), stroke: { color: hex(COLORS.halo), width: 3 } },
    ];
    const mode = PIXI_DEBUG.labelMode ?? "installed";
    if (mode === "installed") {
      const chars = [["a", "z"], ["A", "Z"], ["0", "9"], " '-."] as (string | string[])[];
      BitmapFont.install({ name: "zyx-label-b", style: styles[0], chars, resolution: this.dpr });
      BitmapFont.install({ name: "zyx-label", style: styles[1], chars, resolution: this.dpr });
    }
    for (const l of PIXI_DEBUG.noLabels ? [] : world.labels) {
      const big = l.tier === 0;
      const t = mode === "text" ? new Text({ text: l.text, style: styles[big ? 0 : 1], resolution: this.dpr })
        : mode === "installed" ? new BitmapText({ text: l.text, style: { fontFamily: big ? "zyx-label-b" : "zyx-label", fontSize: big ? 14 : 12 } })
        : new BitmapText({ text: l.text, style: styles[big ? 0 : 1] });
      t.anchor.set(0.5, 1);
      this.screen.addChild(t); this.labels.push({ t, x: l.x, y: l.y, tier: l.tier });
    }
    this.ov = new Graphics(); this.app.stage.addChild(this.ov);
  }
  /** Build (triangulate) every LOD band once, off screen, one band per idle slot. Returns ms per band. */
  async prewarm(): Promise<number[]> {
    const rt = RenderTexture.create({ width: 1, height: 1 }); const ms: number[] = [];
    for (const b of this.bands) {
      await new Promise((r) => (window.requestIdleCallback ?? setTimeout)(r as () => void));
      const t0 = performance.now(); const v = b.visible; b.visible = true;
      this.app.renderer.render({ container: b, target: rt }); b.visible = v; ms.push(performance.now() - t0);
    }
    // labels and markers: lay out every BitmapText once
    await new Promise((r) => (window.requestIdleCallback ?? setTimeout)(r as () => void));
    const t0 = performance.now();
    for (const l of this.labels) l.t.visible = true; for (const m of this.markers) m.s.visible = true;
    this.app.renderer.render({ container: this.screen, target: rt }); ms.push(performance.now() - t0);
    rt.destroy(true); return ms;
  }
  resize(w: number, h: number) { this.app.renderer.resize(w, h); }
  /** Position world content; called by draw and by the linked-map code. */
  applyCamera(cam: Camera) {
    const s = cam.scale;
    this.world.scale.set(s); this.world.position.set(-cam.ox * s, -cam.oy * s);
  }
  draw(cam: Camera, st: DrawState) {
    const s = cam.scale;
    this.applyCamera(cam);
    const bi = this.lod ? st.band : 0;
    for (let i = 0; i < this.bands.length; i++) this.bands[i].visible = i === bi;
    const [vx0, vy0, vx1, vy1] = cam.view(); const pad = 40 / s;
    for (const m of this.markers) {
      const a = st.tierAlpha[m.tier];
      const vis = a > 0 && m.x > vx0 - pad && m.x < vx1 + pad && m.y > vy0 - pad && m.y < vy1 + pad;
      m.s.visible = vis; if (!vis) continue;
      m.s.alpha = a; m.s.position.set((m.x - cam.ox) * s, (m.y - cam.oy) * s);
    }
    // label size: grows slowly with zoom, clamped (min 1x, max 1.35x of the base size)
    const ls = this.lod ? Math.min(1.35, Math.max(1, 1 + 0.12 * Math.log2(s / this.lod.s0))) : 1;
    for (const l of this.labels) {
      const a = st.tierAlpha[l.tier];
      const vis = a > 0 && l.x > vx0 - 200 / s && l.x < vx1 + 200 / s && l.y > vy0 - pad && l.y < vy1 + pad;
      l.t.visible = vis; if (!vis) continue;
      l.t.alpha = a; l.t.scale.set(ls); l.t.position.set((l.x - cam.ox) * s, (l.y - cam.oy) * s - 6);
    }
    this.ov.clear();
    if (st.overlay) {
      for (const r of st.overlay.rects) this.ov.rect((r[0] - cam.ox) * s, (r[1] - cam.oy) * s, (r[2] - r[0]) * s, (r[3] - r[1]) * s);
      this.ov.stroke({ width: 2, color: 0xd0306a });
    }
    this.app.renderer.render(this.app.stage);
  }
  setMarkersVisible(v: boolean) { this.screen.visible = v; }
  async readPixels() {
    const gl = (this.app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const buf = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    // flip vertically to top-down rows
    const out = new Uint8ClampedArray(w * h * 4); const row = w * 4;
    for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    return { w, h, data: out };
  }
  destroy() { this.app.destroy({ removeView: true }, { children: true, texture: true }); void this.host; }
}
