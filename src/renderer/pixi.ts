// PixiJS (WebGL) backend (ADR 0003). Rules learned in the M0 spike:
// - label fonts are installed once with BitmapFont.install (dynamic fonts grew the GPU process to 3.7 GB);
// - lakes are painted over land, never cut as holes (cut() drew slivers across the sea);
// - map geometry lives in a scaled world container; points and labels are placed in screen space.
import { Application, BitmapFont, BitmapText, BlurFilter, Container, Graphics, Rectangle, RenderTexture, Sprite, Texture, TilingSprite } from "pixi.js";
import type { MapModel, Feature } from "../engine/model/map.ts";
import { labelPoint } from "../engine/model/map.ts";
import { outlineRuns } from "../engine/geometry/polygon.ts";
import { BORDER_COLOR, borderDash, REALM_TYPES, realmLook, areaParts, ROAD_DASH, roadColor, markerSymbol, AREA_ORDER, LINE_ORDER, areaFill, labelScale, lineColor, mountainMarks, riverDrawWidths, lineDrawWidth, cellColor, isTown, styleNamed, type Style } from "../engine/style.ts";
import { dashed, taperPolygon } from "../engine/geometry/line.ts";
import { placeAlong } from "../engine/geometry/textpath.ts";
import { realmLabelPath, realmLabelSize } from "../engine/geometry/labelpath.ts";
import { stopsOf } from "../engine/journey.ts";
import { SYMBOLS, stampJitter, stampSize } from "../engine/stamps.ts";
import type { Camera } from "./camera.ts";
import type { MapRenderer } from "./types.ts";

const hex = (c: string) => parseInt(c.slice(1), 16);

/** Fade per zoom threshold, Google Maps style: alpha eases to 0 or 1 over `ms` when the threshold is crossed. */
class Fader {
  private alpha = new Map<number, number>(); private last = 0;
  constructor(private ms = 200) {}
  get(threshold: number, zoom: number) {
    if (!this.alpha.has(threshold)) this.alpha.set(threshold, zoom >= threshold ? 1 : 0);
    return this.alpha.get(threshold)!;
  }
  step(zoom: number, now: number): boolean {
    const dt = this.last ? Math.min(100, now - this.last) : 0; this.last = now; let moving = false;
    for (const [t, a] of this.alpha) {
      const target = zoom >= t ? 1 : 0; if (a === target) continue;
      this.alpha.set(t, target > a ? Math.min(1, a + dt / this.ms) : Math.max(0, a - dt / this.ms)); moving = true;
    }
    return moving;
  }
}

/** A dot, symbol or label in screen space. A label is made the first time it comes into view (`make`): a world of
 * 800 towns spent most of a second making labels nobody could see yet. */
interface ScreenItem { obj: Container | null; make?: () => Container; x: number; y: number; threshold: number; dy: number; scales: boolean; dx?: number; }
/** A label that follows a curve (D6): one glyph per letter, placed along the path on every frame. */
interface CurveItem { path: number[]; box: [number, number, number, number]; glyphs: BitmapText[]; adv: number[]; threshold: number; /** a size in map units (a state's name, issue #9): it grows with the map; `size` is the font size it was measured at */ mapSize?: number; size?: number; }

export class PixiRenderer implements MapRenderer {
  private app = new Application();
  private world = new Container();
  private screen = new Container();
  /** Selection highlight, drawn in screen space over everything. */
  private overlay = new Graphics();
  private selection: { f: Feature; dx: number; dy: number; handles: boolean } | null = null;
  private items: ScreenItem[] = [];
  private curves: CurveItem[] = [];
  private model: MapModel | null = null;
  private fitScale = 1;
  private fader = new Fader();
  private dpr = window.devicePixelRatio || 1;
  private dots = new Map<string, Texture>();
  private fonts = new Set<string>();
  private textures: Texture[] = [];
  private static count = 0;
  /** Fonts are named per renderer, so destroying one renderer never uninstalls another's fonts. */
  private uid = ++PixiRenderer.count;
  /** `resolution`: device pixels per CSS pixel; the screen's by default, more for a sharper PNG export (E2). */
  private style: Style;
  /**
   * `style`: always draw in this style; by default each map is drawn in its own (`style:`, or the project's
   * default the plugin fills in). `resolution`: device pixels per CSS pixel; the screen's by default, more
   * for a sharper PNG export (E2).
   */
  constructor(private fixedStyle?: Style, resolution?: number) { this.style = fixedStyle ?? styleNamed(undefined); if (resolution) this.dpr = resolution; }
  /** The colour behind the map (the host element's background): the sea of the map's style. */
  get background(): string { return this.style.sea; }

  /** Custom stamps still loading, for an export that must wait for them. */
  async assetsLoaded() { await Promise.all([...this.stampTextures.values()].filter((t): t is Promise<void> => t instanceof Promise)); }

  /** What is drawn now, as a canvas (for PNG export): rendered again into a texture, so it does not depend on the screen buffer. */
  snapshot(width: number, height: number): HTMLCanvasElement {
    return this.app.renderer.extract.canvas({ target: this.app.stage, frame: new Rectangle(0, 0, width, height), resolution: this.dpr, clearColor: [0, 0, 0, 0] }) as HTMLCanvasElement;
  }

  async mount(host: HTMLElement, width: number, height: number) {
    // transparent outside the map: a parent drawn on another canvas shows around a child (M4); the sea colour
    // behind the canvases comes from the host element
    await this.app.init({ preference: "webgl", width, height, antialias: true, resolution: this.dpr, autoDensity: true, autoStart: false, backgroundAlpha: 0 });
    this.app.ticker.stop();
    host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world, this.screen, this.overlay);
  }

  /** The canvas this renderer draws on. */
  get canvas(): HTMLCanvasElement { return this.app.canvas; }

  resize(width: number, height: number) { this.app.renderer.resize(width, height); }

  /** Camera scale (screen px per map unit) when the whole map fits the view. Strokes and symbols are sized from it. */
  setFitScale(s: number) { if (Math.abs(s - this.fitScale) / s > 1e-6) { this.fitScale = s; if (this.model) this.setModel(this.model); } }

  /** How long the last setModel's parts took (ms), for the bench harness. */
  lastTimings: Record<string, number> = {};
  setModel(m: MapModel) {
    const t0 = performance.now(); const lap: Record<string, number> = {}; let tl = t0;
    const mark = (k: string) => { const n = performance.now(); lap[k] = n - tl; tl = n; };
    this.model = m;
    for (const c of this.world.removeChildren()) c.destroy({ children: true });
    for (const t of this.textures.splice(0)) t.destroy(true);
    for (const c of this.screen.removeChildren()) c.destroy({ children: true });
    this.items = []; this.curves = [];
    const st = this.fixedStyle ?? styleNamed(m.style);
    if (st !== this.style) { for (const f of this.fonts) BitmapFont.uninstall(f); this.fonts.clear(); this.fontChars.clear(); this.style = st; }
    const s = this.style, px = 1 / this.fitScale;
    const vis = m.features.filter((f) => !f.hidden && f.kind !== "none");
    const bg = new Graphics().rect(0, 0, m.width, m.height).fill(hex(s.sea));
    this.world.addChild(bg);
    // generated realms (states, provinces, cultures, religions) are clipped to the land (issue #9)
    let realmLayer: Container | null = null;
    const landOnly = () => {
      if (realmLayer) return realmLayer;
      const mask = new Graphics(); for (const f of vis) if (f.type === "landmass" && f.kind === "area") mask.poly(f.points, true).fill(0xffffff);
      realmLayer = new Container(); realmLayer.mask = mask; this.world.addChild(mask, realmLayer); return realmLayer;
    };
    for (const t of AREA_ORDER) {
      if (t === "sea" && m.terrain) { mark("areasBeforeRelief"); this.world.addChild(...this.relief(m, vis)); mark("relief"); }
      const fs = vis.filter((f) => f.type === t && f.kind === "area"); if (!fs.length) continue;
      const fill = new Graphics(), edge = new Graphics(); let edges = false;
      if (t === "landmass" && s.ripples.length) this.world.addChild(this.ripples(s, fs.flatMap((f) => outlineRuns(f.points, m.width, m.height)), px));
      if (REALM_TYPES.has(t)) { // a fill and an edge on every part of the area (ADR 0010); a hand-drawn region's edge is dashed (D5)
        for (const f of fs) {
          const look = realmLook(f); const g = new Graphics(), e = new Graphics();
          for (const part of areaParts(f)) {
            g.poly(part, true).fill({ color: hex(look.fill), alpha: look.fillAlpha });
            if (look.dash) for (const d of dashed(part, true, look.dash[0] * px, look.dash[1] * px)) e.poly(d, false); else e.poly(part, true);
          }
          e.stroke({ width: look.edgePx * px, color: hex(look.edge), alpha: 0.9, cap: "round", join: "round" });
          (look.clipToLand ? landOnly() : this.world).addChild(g, e);
        }
        continue;
      }
      for (const f of fs) {
        fill.poly(f.points, true).fill({ color: hex(areaFill(s, t, f.attrs.kind)), alpha: t === "forest" ? s.forestAlpha : 1 });
        if (t === "landmass" || (t === "sea" && f.attrs.kind === "lake")) { for (const r of outlineRuns(f.points, m.width, m.height)) edge.poly(r, false); edges = true; }
      }
      if (edges) edge.stroke(s.coastPx <= 1 ? { width: 1, color: hex(s.coast), pixelLine: true } : { width: s.coastPx * px, color: hex(s.coast), join: "round" });
      this.world.addChild(fill, edge);
    }
    for (const t of LINE_ORDER) {
      const fs = vis.filter((f) => f.type === t && (f.kind === "line" || f.kind === "area")); if (!fs.length) continue;
      const g = new Graphics();
      for (const f of fs) {
        if (t === "mountain-range") {
          const mk = mountainMarks(f.points, 14 * px, 10 * px);
          for (let i = 0; i < mk.length; i += 3) { const x = mk[i], y = mk[i + 1], h = mk[i + 2]; g.moveTo(x - h * 0.6, y + h / 2).lineTo(x, y - h / 2).lineTo(x + h * 0.6, y + h / 2); }
          g.stroke({ width: 1.2 * px, color: hex(s.mountain), cap: "round", join: "round" });
          continue;
        }
        if (t === "border") { const [on, off] = borderDash(f.attrs.kind); for (const d of dashed(f.points, false, on * px, off * px)) g.poly(d, false); g.stroke({ width: 1.6 * px, color: hex(BORDER_COLOR), cap: "round" }); continue; }
        if (t === "river") { // tapered (D2); on a city or district map, water with banks like the sea it runs into
          const poly = taperPolygon(f.points, riverDrawWidths(s, m, f, px));
          if (isTown(m.level)) g.poly(poly, true).fill(hex(s.water)).stroke({ width: s.coastPx * px, color: hex(s.coast), join: "round" });
          else g.poly(poly, true).fill(hex(s.river));
          continue;
        }
        const w = lineDrawWidth(s, t, f.attrs.kind, px);
        const dash = t === "road" ? ROAD_DASH[f.attrs.kind ?? ""] : undefined;
        if (dash) { const d = new Graphics(); for (const run of dashed(f.points, false, dash[0] * px, dash[1] * px)) d.poly(run, false); d.stroke({ width: w, color: hex(roadColor(s, f.attrs.kind)), cap: "round", join: "round" }); this.world.addChild(d); continue; }
        g.poly(f.points, false).stroke({ width: w, color: t === "route" ? 0xb0306a : t === "road" ? hex(roadColor(s, f.attrs.kind)) : hex(lineColor(s, t)), cap: "round", join: "round" });
      }
      this.world.addChild(g);
    }
    const stamps = this.stamps(m, vis); if (stamps.length) this.world.addChild(...stamps); // addChild() with nothing throws
    if (s.paper > 0) this.world.addChild(this.paper(m, px, s.paper));
    mark("areasAndLines");
    // every letter the labels use, so each font is built once (building one again for each new letter cost about a
    // second on a world of 800 towns)
    const letters = vis.map((f) => f.label).join("");
    for (const kind of ["normal", "bold", "italic"] as const) for (const color of [s.label, s.seaLabel]) this.font(0, kind, color, letters);
    this.font(0, "realm", s.label, vis.filter((f) => f.type === "state").map((f) => f.label).join(""));
    mark("fonts");
    // screen space: settlement dots, markers, labels
    for (const f of vis) {
      if (f.kind === "point" && f.type === "settlement") {
        const spr = new Sprite(this.dot(s.settlementPx[f.attrs.kind ?? "town"] ?? 5, s.label)); spr.anchor.set(0.5); spr.scale.set(1 / this.dpr);
        this.addItem(spr, f, f.points[0], f.points[1], 0, false);
      }
      if (f.kind === "point" && f.type === "marker") { // its kind's symbol in a disc (issue #9)
        const spr = new Sprite(this.symbol(markerSymbol(f.attrs))); spr.anchor.set(0.5); spr.scale.set(1 / this.dpr);
        this.addItem(spr, f, f.points[0], f.points[1], 0, false);
      }
      if (f.label && f.type !== "building") {
        const area = f.type === "landmass" || f.type === "sea" || REALM_TYPES.has(f.type);
        const size = f.type === "label" && f.attrs.size ? +f.attrs.size : area ? s.areaLabelPx : s.labelPx[f.rank - 1];
        const font = this.font(Math.round(size), area ? "italic" : f.rank === 1 ? "bold" : "normal", f.type === "sea" ? s.seaLabel : s.label, f.label);
        if (f.type === "state") { // along its length, as large as it fits (issue #9)
          const lp = realmLabelPath(f.points);
          if (lp) { const fsz = PixiRenderer.BASE; this.addCurve(f, lp.path, this.font(fsz, "realm", s.label, f.label), fsz, realmLabelSize(f.label, lp.length, m.width)); continue; }
        }
        const curve = f.type === "label" ? (f.kind === "line" ? f.points : f.attrs.along ? m.features.find((g) => g.id === f.attrs.along && g.kind === "line")?.points : undefined) : undefined;
        if (curve && curve.length >= 4) { this.addCurve(f, curve, font, Math.round(size)); continue; }
        const at = f.type === "label" && f.attrs.x ? [+f.attrs.x, +f.attrs.y] : labelPoint(f); if (!at) continue;
        const make = () => { const txt = new BitmapText({ text: f.label, style: { fontFamily: font, fontSize: Math.round(size) } }); txt.anchor.set(0.5, f.kind === "point" && f.type !== "label" ? 1 : 0.5); return txt; };
        this.addLazy(make, f, at[0], at[1], f.kind === "point" && f.type !== "label" ? -5 : 0, true);
      }
    }
    // journeys (O4): each stop of a route numbered, in screen space
    for (const f of vis) if (f.type === "route") stopsOf(f, m).forEach((st, i) => {
      if (!Number.isFinite(st.x)) return;
      const badge = new Container(); const ring = new Sprite(this.dot(16, "#ffffff")); ring.anchor.set(0.5); ring.scale.set(1 / this.dpr);
      const num = new BitmapText({ text: String(i + 1), style: { fontFamily: this.font(11, "bold", "#b0306a", "0123456789"), fontSize: 11 } }); num.anchor.set(0.5, 0.55);
      badge.addChild(ring, num); this.addItem(badge, f, st.x, st.y, 11, false, 11); // below right of the dot: names are above it
    });
    mark("labels");
    this.prewarm();
    this.lastTimings = { ...lap, total: performance.now() - t0 };
  }

  /**
   * Custom stamps: SVG text for `stamps/<set>/<symbol>.svg`, given by the view (which reads the vault).
   * Null when there is no such file. The renderer turns each into a texture once.
   */
  stampSource: ((set: string, symbol: string) => Promise<string | null>) | null = null;
  /** Called when something loaded later (a custom stamp) needs a new frame. */
  onAsset: (() => void) | null = null;
  private stampTextures = new Map<string, Texture | null | Promise<void>>();

  /** Stamps: built-in symbols as vector shapes in one Graphics, custom ones as sprites; lower symbols in front. */
  private stamps(m: MapModel, vis: Feature[]): Container[] {
    const placed: { f: Feature; x: number; y: number; h: number }[] = [];
    for (const f of vis) if (f.type === "stamp" && f.kind === "points") { const s = stampSize(f, m); for (let i = 0; i < f.points.length; i += 2) placed.push({ f, x: f.points[i], y: f.points[i + 1], h: s * stampJitter(f.points[i], f.points[i + 1]) }); }
    if (!placed.length) return [];
    placed.sort((a, b) => a.y - b.y);
    const g = new Graphics(); const sprites = new Container();
    for (const p of placed) {
      const set = p.f.attrs.set, sym = p.f.attrs.symbol ?? "";
      if (set) {
        const key = set + "/" + sym; const tex = this.stampTextures.get(key);
        if (tex instanceof Texture) { const spr = new Sprite(tex); spr.anchor.set(0.5, 1); spr.height = p.h; spr.width = p.h * (tex.width / tex.height); spr.position.set(p.x, p.y); sprites.addChild(spr); continue; }
        if (tex === undefined) this.loadStamp(set, sym);
        if (tex === undefined || tex instanceof Promise) continue; // drawn when it has loaded
      }
      const parts = SYMBOLS[sym]; // a missing custom file falls back to the built-in symbol of that name, if any
      if (!parts) { g.circle(p.x, p.y - p.h / 2, p.h / 4).stroke({ width: p.h / 12, color: 0xb0306a }); continue; } // unknown symbol: a ring
      for (const part of parts) {
        const q: number[] = []; for (let i = 0; i < part.pts.length; i += 2) q.push(p.x + part.pts[i] * p.h, p.y + part.pts[i + 1] * p.h);
        if (part.fill) g.poly(q, true).fill(hex(part.fill));
        if (part.stroke) g.poly(q, part.closed).stroke({ width: (part.width ?? 0.05) * p.h, color: hex(part.stroke), cap: "round", join: "round" });
      }
    }
    return [g, sprites];
  }

  private loadStamp(set: string, symbol: string) {
    const key = set + "/" + symbol; const src = this.stampSource;
    if (!src) { this.stampTextures.set(key, null); return; }
    this.stampTextures.set(key, (async () => {
      let tex: Texture | null = null;
      try {
        const svg = await src(set, symbol);
        if (svg) {
          const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); await img.decode();
          const w = img.naturalWidth || 128, h = img.naturalHeight || 128, k = 256 / Math.max(w, h); // a 256 px bitmap: sharp at the usual zoom
          const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); tex = Texture.from(c);
        }
      } catch { tex = null; }
      this.stampTextures.set(key, tex);
      if (this.model) { this.setModel(this.model); this.onAsset?.(); }
    })());
  }

  /** Forget loaded custom stamps (a stamp file changed). */
  clearStamps() { for (const t of this.stampTextures.values()) if (t instanceof Texture) t.destroy(true); this.stampTextures.clear(); if (this.model) this.setModel(this.model); }

  /**
   * Pixi builds a label's geometry the first time it is drawn, which made a frame drop when far-away
   * labels first scrolled into view (M2: 100-150 ms while zooming out). Draw every label and symbol
   * once off screen, in idle time after the map loads (the same fix as the M0 spike's level bands).
   */
  private prewarmId = 0;
  private prewarm() {
    const id = ++this.prewarmId;
    const run = () => {
      if (id !== this.prewarmId || !this.app.renderer) return;
      const rt = RenderTexture.create({ width: 1, height: 1 });
      const made = this.items.filter((it) => it.obj); // labels not made yet are made and drawn when they come into view
      const was = made.map((it) => it.obj!.visible);
      for (const it of made) it.obj!.visible = true;
      this.app.renderer.render({ container: this.screen, target: rt });
      made.forEach((it, k) => (it.obj!.visible = was[k]));
      rt.destroy(true);
    };
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
    if (idle) idle(run); else setTimeout(run, 50);
  }

  /** Ripple lines in the sea along the coasts (parchment); the land drawn next covers their inner half. */
  private ripples(s: Style, runs: number[][], px: number): Graphics {
    const g = new Graphics(); const line = 0.8 * px;
    for (const r of [...s.ripples].sort((a, b) => b.px - a.px)) {
      const w = 2 * r.px * px;
      for (const run of runs) g.poly(run, false); g.stroke({ width: w + line, color: hex(s.coast), alpha: r.alpha, join: "round" });
      for (const run of runs) g.poly(run, false); g.stroke({ width: w - line, color: hex(s.sea), join: "round" });
    }
    return g;
  }

  /** Paper grain (parchment): a tile of brown speckles and stains over the map, about one texel per screen pixel at the overview. */
  private paperTex: Texture | null = null;
  private paper(m: MapModel, px: number, strength: number): TilingSprite {
    if (!this.paperTex) {
      const N = 512, c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d")!;
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < 70; k++) { // stains, drawn in all nine copies of the tile so it repeats without seams
        const cx = rnd() * N, cy = rnd() * N, r = 30 + rnd() * 110, a = 0.02 + rnd() * 0.035;
        for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
          const gr = x.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r); gr.addColorStop(0, `rgba(120,85,40,${a})`); gr.addColorStop(1, "rgba(120,85,40,0)");
          x.fillStyle = gr; x.fillRect(0, 0, N, N);
        }
      }
      const img = x.getImageData(0, 0, N, N); // speckles
      for (let i = 0; i < img.data.length; i += 4) { const v = rnd(); if (v > 0.6) { img.data[i] = 90; img.data[i + 1] = 62; img.data[i + 2] = 30; img.data[i + 3] = Math.max(img.data[i + 3], Math.round((v - 0.6) * 90)); } }
      x.putImageData(img, 0, 0);
      this.paperTex = Texture.from(c);
    }
    const t = new TilingSprite({ texture: this.paperTex, width: m.width, height: m.height });
    t.tileScale.set(px); t.alpha = Math.min(1, strength);
    return t;
  }

  /** Relief shading: land cells coloured by height, masked by the land outlines. */
  private relief(m: MapModel, vis: Feature[]): Container[] {
    // Drawn once into a blurred texture (about 2048 px wide), so heights blend instead of showing each cell.
    const t = m.terrain!; const g = new Graphics(); const mask = new Graphics();
    g.rect(0, 0, m.width, m.height).fill(cellColor(this.style, undefined, 20));
    for (let i = 0; i + 1 < t.starts.length; i++) g.poly(Array.from(t.polys.subarray(t.starts[i], t.starts[i + 1])), true).fill(cellColor(this.style, t.biome?.[i], t.height[i]));
    const res = Math.min(4, 2048 / m.width);
    g.filters = [new BlurFilter({ strength: t.spacing * res * 0.45, quality: 4 })];
    const tex = this.app.renderer.generateTexture({ target: g, resolution: res, frame: new Rectangle(0, 0, m.width, m.height) });
    g.destroy();
    this.textures.push(tex);
    const sprite = new Sprite(tex); sprite.width = m.width; sprite.height = m.height;
    for (const f of vis) if (f.type === "landmass" && f.kind === "area") mask.poly(f.points, true).fill(0xffffff);
    sprite.mask = mask;
    return [mask, sprite];
  }

  private addCurve(f: Feature, path: number[], font: string, size: number, mapSize?: number) {
    const glyphs: BitmapText[] = [], adv: number[] = [];
    const spacing = mapSize ? size * 0.12 : 0; // a realm's name is spaced out, as on old maps
    for (const ch of f.label) {
      const g = new BitmapText({ text: ch, style: { fontFamily: font, fontSize: size } }); g.anchor.set(0.5, 0.5);
      glyphs.push(g); adv.push((ch === " " ? size * 0.3 : g.width * 0.92) + spacing); this.screen.addChild(g); // a little tighter: the halo widens each glyph
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < path.length; i += 2) { x0 = Math.min(x0, path[i]); x1 = Math.max(x1, path[i]); y0 = Math.min(y0, path[i + 1]); y1 = Math.max(y1, path[i + 1]); }
    this.curves.push({ path, box: [x0, y0, x1, y1], glyphs, adv, threshold: f.minZoom ?? this.style.rankZoom[Math.min(5, Math.max(1, f.rank)) - 1], ...(mapSize ? { mapSize, size } : {}) });
  }

  private addItem(obj: Container, f: Feature, x: number, y: number, dy: number, scales: boolean, dx = 0) {
    const threshold = f.minZoom ?? this.style.rankZoom[Math.min(5, Math.max(1, f.rank)) - 1];
    this.screen.addChild(obj); this.items.push({ obj, x, y, threshold, dy, scales, ...(dx ? { dx } : {}) });
  }
  private addLazy(make: () => Container, f: Feature, x: number, y: number, dy: number, scales: boolean) {
    const threshold = f.minZoom ?? this.style.rankZoom[Math.min(5, Math.max(1, f.rank)) - 1];
    this.items.push({ obj: null, make, x, y, threshold, dy, scales });
  }
  /** A symbol (an emoji) in a light disc with a dark rim, 22 px across: a marker (issue #9) */
  private symbol(ch: string): Texture {
    const key = "sym" + ch; let t = this.dots.get(key);
    if (!t) {
      const D = 22, c = document.createElement("canvas"); const n = Math.ceil((D + 2) * this.dpr); c.width = c.height = n;
      const x = c.getContext("2d")!; x.scale(this.dpr, this.dpr);
      x.fillStyle = this.style.halo; x.strokeStyle = this.style.label; x.lineWidth = 1.2;
      x.beginPath(); x.arc(D / 2 + 1, D / 2 + 1, D / 2, 0, Math.PI * 2); x.fill(); x.stroke();
      x.font = "14px 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillStyle = this.style.label; x.fillText(ch, D / 2 + 1, D / 2 + 2);
      t = Texture.from(c); this.dots.set(key, t);
    }
    return t;
  }
  private dot(d: number, color: string): Texture {
    const key = d + color; let t = this.dots.get(key);
    if (!t) {
      const c = document.createElement("canvas"); const n = Math.ceil((d + 3) * this.dpr); c.width = c.height = n;
      const x = c.getContext("2d")!; x.scale(this.dpr, this.dpr);
      x.fillStyle = color; x.strokeStyle = this.style.halo; x.lineWidth = 1.5;
      x.beginPath(); x.arc((d + 3) / 2, (d + 3) / 2, d / 2, 0, Math.PI * 2); x.fill(); x.stroke();
      t = Texture.from(c); this.dots.set(key, t);
    }
    return t;
  }
/**
   * One bitmap font per style and colour, at a single base size; labels scale it with fontSize. Only the
   * characters the map uses are rendered, and a font is rebuilt with more when a new label needs them.
   * (Installing a full font per label size cost 4.4 s once settlements, rivers and forests had names.)
   */
  private static readonly BASE = 24;
  private fontChars = new Map<string, Set<string>>();
  private font(_size: number, kind: "normal" | "bold" | "italic" | "realm", color: string, text: string): string {
    const name = `zyx${this.uid}-${this.style.name}-${kind}-${color.slice(1)}`; // per renderer: fonts are global in Pixi, and a neighbour map (M4) has its own renderer
    const have = this.fontChars.get(name);
    const need = [...new Set(text)].filter((ch) => !have?.has(ch));
    if (!have || need.length) {
      const chars = new Set([...(have ?? []), ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '-.,", ...need]);
      if (have) BitmapFont.uninstall(name);
      BitmapFont.install({ name, chars: [...chars].join(""), resolution: this.dpr * (kind === "realm" ? 3 : 1.5), style: { // a realm's name is drawn large: a sharper font
        fontFamily: this.style.font, fontSize: PixiRenderer.BASE, fill: hex(color), fontWeight: kind === "bold" ? "bold" : "normal",
        fontStyle: kind === "italic" ? "italic" : "normal", stroke: { color: hex(this.style.halo), width: 3 * PixiRenderer.BASE / 14, join: "round" },
      } });
      this.fontChars.set(name, chars); this.fonts.add(name);
    }
    return name;
  }

  /** Highlight a feature, optionally shifted by (dx, dy) map units while it is being dragged. */
  setSelection(f: Feature | null, dx = 0, dy = 0, handles = false) { this.selection = f ? { f, dx, dy, handles } : null; }
  /** A line being drawn (map units), with the points clicked so far marked. */
  setDraft(points: number[] | null, color = 0x2f80ed, brush = 0) { this.draft = points && points.length >= 2 ? { points, color, brush } : null; }
  private draft: { points: number[]; color: number; brush: number } | null = null;
  /** The brush outline under the pointer: centre and radius in map units, or null. */
  setCursor(c: [number, number, number] | null) { this.cursor = c; }
  private cursor: [number, number, number] | null = null;

  private drawSelection(cam: Camera) {
    const o = this.overlay; o.clear();
    if (this.draft) {
      const d = this.draft; const pts: number[] = [];
      for (let i = 0; i < d.points.length; i += 2) pts.push((d.points[i] - cam.ox) * cam.scale, (d.points[i + 1] - cam.oy) * cam.scale);
      if (d.brush > 0) { // a brush stroke: as wide as the brush, see-through
        const w = d.brush * 2 * cam.scale;
        if (pts.length === 2) o.circle(pts[0], pts[1], w / 2).fill({ color: d.color, alpha: 0.45 });
        else o.poly(pts, false).stroke({ width: w, color: d.color, alpha: 0.45, cap: "round", join: "round" });
      } else o.poly(pts, false).stroke({ width: 4, color: 0xffffff, alpha: 0.7 }).poly(pts, false).stroke({ width: 2, color: d.color });
      if (!d.brush && d.points.length <= 400) for (let i = 0; i < pts.length; i += 2) o.circle(pts[i], pts[i + 1], 3).fill(d.color);
    }
    if (this.cursor) {
      const [x, y, r] = this.cursor; const cx = (x - cam.ox) * cam.scale, cy = (y - cam.oy) * cam.scale, cr = r * cam.scale;
      o.circle(cx, cy, cr).stroke({ width: 3, color: 0xffffff, alpha: 0.8 }).circle(cx, cy, cr).stroke({ width: 1.5, color: 0x333333 });
    }
    const sel = this.selection; if (!sel) return;
    const { f, dx, dy } = sel; const s = cam.scale;
    const X = (x: number) => (x + dx - cam.ox) * s, Y = (y: number) => (y + dy - cam.oy) * s;
    const color = 0x2f80ed;
    if (f.kind === "point" || (f.type === "label" && f.attrs.x !== undefined)) {
      const [x, y] = f.type === "label" ? [+f.attrs.x, +f.attrs.y] : [f.points[0], f.points[1]];
      o.circle(X(x), Y(y), 9).stroke({ width: 3, color: 0xffffff }).circle(X(x), Y(y), 9).stroke({ width: 1.5, color });
      return;
    }
    const pts: number[] = []; for (let i = 0; i < f.points.length; i += 2) pts.push(X(f.points[i]), Y(f.points[i + 1]));
    if (f.kind === "points") { // a stamp group: a ring at each symbol's foot
      for (let i = 0; i < pts.length; i += 2) o.circle(pts[i], pts[i + 1], 6).stroke({ width: 3, color: 0xffffff, alpha: 0.8 }).circle(pts[i], pts[i + 1], 6).stroke({ width: 1.5, color });
      return;
    }
    o.poly(pts, f.kind === "area").stroke({ width: 4, color: 0xffffff, alpha: 0.8 });
    o.poly(pts, f.kind === "area").stroke({ width: 2, color });
    if (sel.handles) for (let i = 0; i < pts.length; i += 2) if (pts[i] > -8 && pts[i + 1] > -8 && pts[i] < cam.w + 8 && pts[i + 1] < cam.h + 8) o.rect(pts[i] - 4, pts[i + 1] - 4, 8, 8).fill(0xffffff).rect(pts[i] - 4, pts[i + 1] - 4, 8, 8).stroke({ width: 1.5, color });
  }

  draw(cam: Camera, now: number): boolean {
    const s = cam.scale; const zoom = s / this.fitScale;
    this.world.scale.set(s); this.world.position.set(-cam.ox * s, -cam.oy * s);
    const moving = this.fader.step(zoom, now);
    const ls = labelScale(this.style, zoom);
    const [vx0, vy0, vx1, vy1] = cam.view(); const pad = 150 / s;
    for (const it of this.items) {
      const a = this.fader.get(it.threshold, zoom);
      const vis = a > 0 && it.x > vx0 - pad && it.x < vx1 + pad && it.y > vy0 - pad && it.y < vy1 + pad;
      if (!vis) { if (it.obj) it.obj.visible = false; continue; }
      if (!it.obj) { it.obj = it.make!(); this.screen.addChild(it.obj); }
      it.obj.visible = true;
      it.obj.alpha = a; if (it.scales) it.obj.scale.set(ls);
      it.obj.position.set((it.x - cam.ox) * s + (it.dx ?? 0), (it.y - cam.oy) * s + it.dy);
    }
    for (const c of this.curves) {
      const a = this.fader.get(c.threshold, zoom); const [bx0, by0, bx1, by1] = c.box;
      const k = c.mapSize ? Math.min(c.mapSize * s, 72) / c.size! : ls; // a realm's name grows with the map, up to 72 px; other curved labels keep their screen size
      const vis = a > 0 && bx1 > vx0 - pad && bx0 < vx1 + pad && by1 > vy0 - pad && by0 < vy1 + pad && (!c.mapSize || c.mapSize * s >= 7);
      for (const g of c.glyphs) g.visible = vis; if (!vis) continue;
      const sp: number[] = []; for (let i = 0; i < c.path.length; i += 2) sp.push((c.path[i] - cam.ox) * s, (c.path[i + 1] - cam.oy) * s);
      const adv = c.adv.map((w) => w * k);
      let at = placeAlong(sp, adv);
      if (!at) { // the curve is shorter than the text at this zoom: straight, centred on the curve's middle
        const mid = Math.floor(sp.length / 4) * 2; const total = adv.reduce((p, q) => p + q, 0); let x = sp[mid] - total / 2; at = [];
        for (const w of adv) { at.push(x + w / 2, sp[mid + 1], 0); x += w; }
      }
      c.glyphs.forEach((g, i) => { g.alpha = a; g.scale.set(k); g.position.set(at![i * 3], at![i * 3 + 1]); g.rotation = at![i * 3 + 2]; });
    }
    this.drawSelection(cam);
    this.app.renderer.render(this.app.stage);
    return moving;
  }

  destroy() {
    for (const f of this.fonts) BitmapFont.uninstall(f);
    for (const t of this.dots.values()) t.destroy(true);
    this.paperTex?.destroy(true);
    this.app.destroy({ removeView: true }, { children: true });
  }
}
