// Q3: linked child maps on the PixiJS renderer. Spike code.
import { Container, Graphics } from "pixi.js";
import type { App } from "obsidian";
import type { MapView } from "../view/MapView.ts";
import type { PixiRenderer } from "../view/renderers/pixi.ts";
import { COLORS, hex } from "../view/renderers/types.ts";
import { clipToChild, onBorder, type ChildGeom, type Rect } from "../world/clip.ts";
import { parse } from "../zyxm/parser.ts";
import { serialize, feature, section, coords, frontmatter, str, num } from "../zyxm/serializer.ts";
import type { Node, Stmt } from "../zyxm/model.ts";
import { pointInRing } from "../world/synth.ts";

export const DIR = "spike-maps";
export const PARENT = `${DIR}/world-synth.zyxm`;
const CHILD_W = 2560;

export interface Child { file: string; rect: Rect; k: number; W: number; H: number; geom?: ChildGeom; c?: Container; loadMs?: number; }

export class LinkedMaps {
  children: Child[] = [];
  mode: "switch" | "crossfade" = "switch";
  /** Current document: null = parent. */
  active: Child | null = null;
  alpha = 0; // child alpha in crossfade
  log: { t: number; ev: string }[] = [];
  outlinesOnly = false; // for alignment checks: no streets, no markers
  private view: MapView; private app: App;
  constructor(view: MapView, app: App) {
    this.view = view; this.app = app;
    view.hooks.beforeDraw = () => this.beforeDraw();
    view.hooks.onSelect = (r) => void this.createChild(r);
    view.extraHud = () => `${this.active ? "child " + this.active.file.split("/").pop() : "parent"}${this.mode === "crossfade" ? " a=" + this.alpha.toFixed(2) : ""}  (shift-drag: new child; hold Ctrl: outlines)`;
  }
  get r() { return this.view.r as PixiRenderer; }

  async ensureParent() {
    const a = this.app.vault.adapter;
    if (!(await a.exists(DIR))) await a.mkdir(DIR);
    if (!(await a.exists(PARENT))) {
      const w = this.view.world;
      const doc = { front: frontmatter([["zyxm", "0.1"], ["name", "Synthetic world"], ["level", "world"], ["seed", String(w.seed)], ["size", `${w.width} x ${w.height}`]]),
        body: [section("intent", null, [{ kind: "stmt", form: "text", text: str("Spike world: value-noise continents, 200k coast vertices."), attrs: [], hasParens: false, multiline: false, children: [], pos: { line: 0, col: 0 } } as Stmt]), { kind: "blank" } as Node] };
      await a.write(PARENT, serialize(doc));
    }
  }
  /** Read submap lines from the parent file. */
  async loadChildren() {
    await this.ensureParent();
    const { doc } = parse(await this.app.vault.adapter.read(PARENT));
    this.children = [];
    for (const n of doc.body) {
      if (n.kind !== "stmt" || n.type !== "submap") continue;
      const map = n.attrs.find((x) => x.key === "map")!.raw.slice(2, -2);
      const v = n.attrs.find((x) => x.key === "area")!.raw.slice(1, -1).split(/\s+/).map(Number);
      const rect: Rect = [v[0], v[1], v[0] + v[2], v[1] + v[3]];
      const k = CHILD_W / v[2];
      this.children.push({ file: `${DIR}/${map}.zyxm`, rect, k, W: CHILD_W, H: v[3] * k });
    }
    return this.children;
  }

  /** Create a child map file for a parent-space rect. Returns timings and file size. */
  async createChild(rect: Rect) {
    const t0 = performance.now();
    await this.ensureParent();
    const w = this.view.world; const k = CHILD_W / (rect[2] - rect[0]);
    const g = clipToChild(w.lands, w.rivers, rect, k);
    const t1 = performance.now();
    const id = `child-${this.children.length + 1}`;
    const area = `${num(rect[0], 3)} ${num(rect[1], 3)} ${num(rect[2] - rect[0], 3)} ${num(rect[3] - rect[1], 3)}`;
    const inh: Node[] = [];
    g.lands.forEach((l, i) => {
      inh.push(feature("landmass", [], { name: `land${i + 1}`, children: coords(l.outer, 8, 2) }));
      l.holes.forEach((h, j) => inh.push(feature("sea", [["kind", "lake"]], { name: `land${i + 1}_lake${j + 1}`, children: coords(h, 8, 2) })));
    });
    g.rivers.forEach((r, i) => inh.push(feature("river", [], { name: `river${i + 1}`, children: coords(r, 8, 2) })));
    const doc = {
      front: frontmatter([["zyxm", "0.1"], ["name", id], ["level", "city"], ["seed", String(1000 + this.children.length)], ["size", `${num(CHILD_W, 2)} x ${num((rect[3] - rect[1]) * k, 2)}`], ["parent", "[[world-synth]]"], ["area", `"${area}"`]]),
      body: [
        section("inherited", [["from", "[[world-synth]]"], ["area", `"${area}"`], ["scale", num(k, 6)]], inh), { kind: "blank" } as Node,
        section("streets", null, []),
      ] as Node[],
    };
    (doc.body[2] as Stmt).type = "layer"; (doc.body[2] as Stmt).hasParens = true; (doc.body[2] as Stmt).form = "feature";
    (doc.body[2] as Stmt).children = [feature("road", [["kind", "street"], ["count", "400"]], { form: "generate" })];
    const text = serialize(doc);
    const file = `${DIR}/${id}.zyxm`;
    await this.app.vault.adapter.write(file, text);
    // append the submap line to the parent: a one-line diff
    const parentText = await this.app.vault.adapter.read(PARENT);
    const pdoc = parse(parentText).doc;
    pdoc.body.push(feature("submap", [["map", `[[${id}]]`], ["area", `"${area}"`], ["level", "city"]]));
    await this.app.vault.adapter.write(PARENT, serialize(pdoc));
    const t2 = performance.now();
    await this.loadChildren();
    this.view.invalidate();
    return { file, bytes: text.length, clipMs: t1 - t0, writeMs: t2 - t1, lands: g.lands.length, rivers: g.rivers.length };
  }

  /** Parse a child file and build its Pixi container (in child coords). */
  async loadChild(ch: Child) {
    if (ch.c) return;
    const t0 = performance.now();
    const { doc, problems } = parse(await this.app.vault.adapter.read(ch.file));
    if (problems.length) console.warn("zyx spike: child problems", problems);
    const geom: ChildGeom = { lands: [], rivers: [] };
    const pts = (s: Stmt) => s.children.flatMap((c) => (c.kind === "stmt" && c.form === "coords" ? c.text!.split(" ").flatMap((p) => p.split(",").map(Number)) : []));
    const inh = doc.body.find((n): n is Stmt => n.kind === "stmt" && n.type === "inherited")!;
    const byName = new Map<string, { outer: number[]; holes: number[][] }>();
    for (const n of inh.children) {
      if (n.kind !== "stmt") continue;
      if (n.type === "landmass") { const l = { outer: pts(n), holes: [] as number[][] }; byName.set(n.name!, l); geom.lands.push(l); }
      else if (n.type === "sea") byName.get(n.name!.replace(/_lake\d+$/, ""))?.holes.push(pts(n));
      else if (n.type === "river") geom.rivers.push(pts(n));
    }
    ch.geom = geom;
    ch.c = this.buildChild(ch);
    this.r.app.stage.addChildAt(ch.c, 1);
    ch.c.visible = false;
    // build GPU geometry now (off screen), so the switch frame does not pay for it
    const { RenderTexture } = await import("pixi.js");
    const rt = RenderTexture.create({ width: 1, height: 1 }); ch.c.visible = true;
    this.r.app.renderer.render({ container: ch.c, target: rt }); ch.c.visible = false; rt.destroy(true);
    ch.loadMs = performance.now() - t0;
    this.log.push({ t: performance.now(), ev: `loaded ${ch.file} in ${ch.loadMs.toFixed(0)} ms` });
  }

  private buildChild(ch: Child): Container {
    const g = ch.geom!; const c = new Container();
    const bg = new Graphics().rect(0, 0, ch.W, ch.H).fill(hex(COLORS.sea));
    const fill = new Graphics(), coast = new Graphics(), riv = new Graphics(), streets = new Graphics();
    const lakes = new Graphics();
    for (const l of g.lands) { fill.poly(l.outer, true).fill(hex(COLORS.land)); for (const h of l.holes) lakes.poly(h, true).fill(hex(COLORS.sea)); }
    // coast: skip edges that lie on the child border (clip artefacts)
    const strokeRing = (r: number[]) => {
      const n = r.length / 2; let open = false;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n; const ax = r[i * 2], ay = r[i * 2 + 1], bx = r[j * 2], by = r[j * 2 + 1];
        if (onBorder(ax, ay, bx, by, ch.W, ch.H, 0.02)) { open = false; continue; }
        if (!open) { coast.moveTo(ax, ay); open = true; }
        coast.lineTo(bx, by);
      }
    };
    for (const l of g.lands) { strokeRing(l.outer); l.holes.forEach(strokeRing); }
    coast.stroke({ width: 1, color: hex(COLORS.coast), pixelLine: true });
    for (const r of g.rivers) riv.poly(r, false);
    riv.stroke({ width: 1, color: hex(COLORS.river), pixelLine: true });
    // child-only detail: a street grid on land (stands in for the city generator)
    const step = 40;
    const onLand = (x: number, y: number) => g.lands.some((l) => pointInRing(x, y, l.outer as unknown as Float32Array) && !l.holes.some((h) => pointInRing(x, y, h as unknown as Float32Array)));
    for (let y = step / 2; y < ch.H; y += step) for (let x = 0; x < ch.W; x += step) if (onLand(x + step / 2, y)) streets.moveTo(x, y).lineTo(x + step, y);
    for (let x = step / 2; x < ch.W; x += step) for (let y = 0; y < ch.H; y += step) if (onLand(x, y + step / 2)) streets.moveTo(x, y).lineTo(x, y + step);
    streets.stroke({ width: 1, color: 0xb9a77f, pixelLine: true });
    streets.label = "streets";
    c.addChild(bg, fill, lakes, streets, coast, riv);
    return c;
  }

  /** Coverage of the view by a child rect: min(rect/view) in each axis, and whether the view centre is inside. */
  private cover(ch: Child) {
    const cam = this.view.cam; const s = cam.scale;
    const rw = (ch.rect[2] - ch.rect[0]) * s, rh = (ch.rect[3] - ch.rect[1]) * s;
    const [cx, cy] = cam.toWorld(cam.w / 2, cam.h / 2);
    const inside = cx > ch.rect[0] && cx < ch.rect[2] && cy > ch.rect[1] && cy < ch.rect[3];
    return { r: Math.min(rw / cam.w, rh / cam.h), inside };
  }

  private beforeDraw() {
    const st = this.view as unknown as { overlayOn: boolean };
    const cam = this.view.cam;
    let target: Child | null = null; let ratio = 0;
    for (const ch of this.children) {
      const { r, inside } = this.cover(ch);
      if (inside && r > 0.3 && !ch.c) void this.loadChild(ch).then(() => this.view.invalidate()); // preload while approaching
      if (inside && r > ratio) { ratio = r; target = ch; }
    }
    const prev = this.active;
    if (this.mode === "switch") {
      // hysteresis: switch in when the area covers the view, back out when it covers < 90 %
      if (!this.active && target?.c && ratio >= 1) this.active = target;
      else if (this.active && (target !== this.active || ratio < 0.9)) this.active = null;
      this.alpha = this.active ? 1 : 0;
    } else {
      this.alpha = target?.c ? Math.min(1, Math.max(0, (ratio - 0.6) / 0.4)) : 0;
      this.active = this.alpha >= 1 ? target : null;
    }
    if (prev !== this.active) this.log.push({ t: performance.now(), ev: this.active ? `into ${this.active.file}` : "back to parent" });
    const shown = this.mode === "crossfade" ? (this.alpha > 0 ? target : null) : this.active;
    for (const ch of this.children) {
      if (!ch.c) continue;
      ch.c.visible = ch === shown;
      if (ch === shown) {
        // child camera: scale s/k, origin (cam.o - rect.xy) * k
        const s = cam.scale / ch.k;
        ch.c.scale.set(s); ch.c.position.set((ch.rect[0] - cam.ox) * cam.scale, (ch.rect[1] - cam.oy) * cam.scale);
        ch.c.alpha = this.mode === "crossfade" ? this.alpha : 1;
        const streets = ch.c.children.find((x) => x.label === "streets"); if (streets) streets.visible = !this.outlinesOnly;
      }
    }
    // switching documents: the parent is not drawn at all while a child is active
    this.r.world.visible = !this.active;
    this.r.setMarkersVisible(!this.active && !this.outlinesOnly);
    this.view.overlayRects = st.overlayOn && !this.active ? this.children.map((c) => c.rect) : null;
  }
}
