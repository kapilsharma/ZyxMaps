import type { Camera } from "../camera.ts";
import type { World, Ring } from "../../world/synth.ts";
import type { LodData } from "../../world/lod.ts";
import { COLORS, DrawState, MapRenderer } from "./types.ts";

function ringsPath(lands: { outer: Ring; holes: Ring[] }[]) {
  const p = new Path2D();
  const add = (r: Ring) => { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); p.closePath(); };
  for (const l of lands) { add(l.outer); for (const h of l.holes) add(h); }
  return p;
}
function riversPath(rivers: Float32Array[]) {
  const p = new Path2D();
  for (const r of rivers) { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); }
  return p;
}

export function markerSprites(dpr: number) {
  const mk = (size: number, f: (c: CanvasRenderingContext2D, s: number) => void) => {
    const c = document.createElement("canvas"); c.width = c.height = Math.ceil(size * dpr);
    const x = c.getContext("2d")!; x.scale(dpr, dpr); f(x, size); return c;
  };
  return [
    mk(8, (c, s) => { c.fillStyle = COLORS.village; c.strokeStyle = COLORS.halo; c.lineWidth = 1.5; c.beginPath(); c.arc(s / 2, s / 2, s / 2 - 1, 0, 7); c.fill(); c.stroke(); }),
    mk(12, (c, s) => { c.fillStyle = COLORS.mountain; c.beginPath(); c.moveTo(s / 2, 1); c.lineTo(s - 1, s - 2); c.lineTo(1, s - 2); c.closePath(); c.fill(); }),
    mk(7, (c, s) => { c.fillStyle = COLORS.tree; c.beginPath(); c.arc(s / 2, s / 2, s / 2 - 0.5, 0, 7); c.fill(); }),
  ];
}

export class CanvasRenderer implements MapRenderer {
  readonly name = "canvas";
  private cv!: HTMLCanvasElement; private ctx!: CanvasRenderingContext2D;
  private world!: World; private lod: LodData | null = null;
  private land: Path2D[] = []; private rivers: Path2D[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private dpr = window.devicePixelRatio || 1; private w = 0; private h = 0;

  async init(host: HTMLElement, world: World, lod: LodData | null, w: number, h: number) {
    this.world = world; this.lod = lod;
    this.cv = host.createEl("canvas"); this.ctx = this.cv.getContext("2d", { alpha: false })!;
    if (lod) { this.land = lod.bands.map((b) => ringsPath(b.lands)); this.rivers = lod.bands.map((b) => riversPath(b.rivers)); }
    else { this.land = [ringsPath(world.lands)]; this.rivers = [riversPath(world.rivers)]; }
    this.sprites = markerSprites(this.dpr);
    this.resize(w, h);
  }
  resize(w: number, h: number) {
    this.w = w; this.h = h;
    this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr);
    this.cv.style.width = w + "px"; this.cv.style.height = h + "px";
  }
  draw(cam: Camera, st: DrawState) {
    const c = this.ctx, d = this.dpr, s = cam.scale;
    const bi = this.lod ? st.band : 0;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = COLORS.sea; c.fillRect(0, 0, this.w, this.h);
    c.setTransform(d * s, 0, 0, d * s, -cam.ox * s * d, -cam.oy * s * d);
    c.fillStyle = COLORS.land; c.fill(this.land[bi], "evenodd");
    c.strokeStyle = COLORS.coast; c.lineWidth = 1 / s; c.stroke(this.land[bi]);
    c.strokeStyle = COLORS.river; c.lineWidth = 1.3 / s; c.lineJoin = "round"; c.stroke(this.rivers[bi]);
    // screen-space markers and labels
    c.setTransform(d, 0, 0, d, 0, 0);
    const [vx0, vy0, vx1, vy1] = cam.view(); const pad = 20 / s;
    const sp = this.sprites;
    let lastA = -1;
    for (const m of this.world.markers) {
      if (m.x < vx0 - pad || m.x > vx1 + pad || m.y < vy0 - pad || m.y > vy1 + pad) continue;
      const a = st.tierAlpha[m.tier]; if (a <= 0) continue;
      if (a !== lastA) { c.globalAlpha = a; lastA = a; }
      const img = sp[m.kind]; const sz = img.width / d;
      c.drawImage(img, (m.x - cam.ox) * s - sz / 2, (m.y - cam.oy) * s - sz / 2, sz, sz);
    }
    c.textAlign = "center"; c.lineWidth = 3; c.strokeStyle = COLORS.halo; c.fillStyle = COLORS.label; c.lineJoin = "round";
    let lastTier = -1;
    for (const l of this.world.labels) {
      if (l.x < vx0 - 200 / s || l.x > vx1 + 200 / s || l.y < vy0 - pad || l.y > vy1 + pad) continue;
      const a = st.tierAlpha[l.tier]; if (a <= 0) continue;
      if (l.tier !== lastTier) { c.font = l.tier === 0 ? "bold 14px sans-serif" : "12px sans-serif"; lastTier = l.tier; }
      c.globalAlpha = a;
      const x = (l.x - cam.ox) * s, y = (l.y - cam.oy) * s - 6;
      c.strokeText(l.text, x, y); c.fillText(l.text, x, y);
    }
    c.globalAlpha = 1;
    if (st.overlay) {
      c.strokeStyle = "#d0306a"; c.lineWidth = 2; c.setLineDash([6, 4]);
      for (const r of st.overlay.rects) c.strokeRect((r[0] - cam.ox) * s, (r[1] - cam.oy) * s, (r[2] - r[0]) * s, (r[3] - r[1]) * s);
      c.setLineDash([]);
    }
  }
  async readPixels() {
    const d = this.ctx.getImageData(0, 0, this.cv.width, this.cv.height);
    return { w: d.width, h: d.height, data: d.data };
  }
  destroy() { this.cv.remove(); }
}
