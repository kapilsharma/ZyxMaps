// Map editing in the view (M3): select, move, rename, re-rank, delete, undo and redo (slice 3.1);
// draw rivers and roads, flow downhill, edit the points of a line or area (slice 3.2); the land, water,
// forest and district brush (slice 3.3); stamps and scatter (slice 3.4); labels, regions and borders (slice 3.5).
// Every change is a text edit made by the engine (ADR 0002, 0006); this class only turns gestures into
// those edits and keeps the undo history.
import { Notice, setIcon } from "obsidian";
import type { Feature, MapModel, Terrain } from "../engine/model/map.ts";
import { hitTest, overrideAnchor } from "../engine/geometry/hit.ts";
import { addToLayer, removeOverrideAt, retargetOverride } from "../engine/format/edit.ts";
import { routeStatement } from "../engine/journey.ts";
import { pointInPolygon } from "../engine/geometry/polygon.ts";
import { simplifyOpen } from "../engine/geometry/simplify.ts";
import { chaikinOpen } from "../engine/geometry/line.ts";
import { heightGrid, downhillPath, type HeightGrid } from "../engine/geometry/downhill.ts";
import { freeId, setNote, keepAsDrawn, addLabel, addLine, addStamps, eraseStamps, deleteFeatureOnMap, moveFeature, moveLand, moveVertex, paintFeatures, removeVertex, renameFeature, rerankFeature, type BrushTarget, type EditResult } from "../engine/format/featureEdit.ts";
import { SYMBOL_NAMES, scatterPoints } from "../engine/stamps.ts";
import type { Camera } from "../renderer/camera.ts";
import type { PixiRenderer } from "../renderer/pixi.ts";

/** What the editor needs from the view. */
export interface EditorHost {
  readonly mapEl: HTMLElement;
  readonly cam: Camera;
  readonly renderer: PixiRenderer | null;
  model(): MapModel | null;
  /** Custom stamps in the map's project (`stamps/<set>/<symbol>.svg`). */
  customStamps(): { set: string; symbol: string }[];
  /** Make a sub-map of this area (map units): asks for its name and level, writes the files (M4). */
  createSubmap(area: [number, number, number, number]): void;
  /** Notes (M5, O3): open one, preview it on hover, tell whether it exists, pick one for a feature. */
  openNote(link: string, newTab: boolean): void;
  hoverNote(e: MouseEvent, link: string): void;
  noteExists(link: string): boolean;
  pickNote(f: Feature): void;
  text(): string;
  /** Replace the text (saved, re-parsed, regenerated if needed). */
  setText(next: string): void;
  redraw(): void;
  goToLine(line: number): void;
  panned(): void;
}

export type Tool = "select" | "river" | "road" | "border" | "label" | "brush" | "stamp" | "submap" | "journey";
const ROAD_KINDS = ["highway", "road", "path", "sea-route"];
const STREET_KINDS = ["street", "alley", "road", "path"];
const BORDER_KINDS = ["national", "regional", "disputed"];
const TYPE_NAMES: Record<string, string> = { landmass: "Landmass", sea: "Water", river: "River", "mountain-range": "Mountain range", forest: "Forest", settlement: "Settlement", road: "Road", label: "Label", marker: "Marker", district: "District", wall: "Wall", building: "Building", route: "Route" };
const HINTS: Record<Tool, string> = {
  select: "",
  river: "River: drag to draw, or click points and press Enter. Esc cancels. Right-drag pans.",
  road: "Road: drag to draw, or click points and press Enter. Esc cancels. Right-drag pans.",
  border: "Border: drag to draw, or click points and press Enter. Esc cancels. Right-drag pans.",
  label: "Label: click to place text, or drag a curve for the text to follow. Right-drag pans.",
  journey: "Journey: click the places it passes through, in order: settlements, markers, buildings (a click elsewhere adds a marker); Enter finishes, Esc cancels.",
  submap: "Sub-map: drag a rectangle around the area to map one level down. Right-drag pans.",
  stamp: "Stamp: click to place one, drag to place a row, or scatter. Alt-drag erases symbols. Right-drag pans.",
  brush: "Brush: drag to paint. Alt paints the opposite (water, clearing). [ and ] change the size. Right-drag pans.",
};
const BRUSH_NAMES: Record<BrushTarget, string> = { land: "Land", water: "Water", forest: "Forest", "clear-forest": "Clear forest", district: "District", "clear-district": "Clear district", region: "Region", "clear-region": "Clear region" };
const OPPOSITE: Record<BrushTarget, BrushTarget> = { land: "water", water: "land", forest: "clear-forest", "clear-forest": "forest", district: "clear-district", "clear-district": "district", region: "clear-region", "clear-region": "region" };
const BRUSH_COLOR: Record<BrushTarget, number> = { land: 0xb59b6d, water: 0x4f7fa3, forest: 0x4c7a3d, "clear-forest": 0xc9b98f, district: 0xa0614a, "clear-district": 0xd8d0c0, region: 0xc0504d, "clear-region": 0xd8d0c0 };

type Drag =
  | { mode: "pan"; sx: number; sy: number; moved: boolean; hit: Feature | null }
  | { mode: "move"; sx: number; sy: number; wx: number; wy: number; moved: boolean; dx: number; dy: number }
  | { mode: "vertex"; sx: number; sy: number; moved: boolean; index: number; x: number; y: number }
  | { mode: "stroke"; sx: number; sy: number; moved: boolean; points: number[]; alt?: boolean };

export class MapEditor {
  selected: string | null = null;
  tool: Tool = "select";
  roadKind = "road";
  borderKind = "national";
  flowDownhill = false;
  brushTarget: BrushTarget = "land";
  /** Brush radius in screen pixels: the same feel at any zoom. */
  brushSize = 24;
  /** Stamp: symbol (`mountain`, or `set/symbol` for a custom one), its height on screen in px, and scatter. */
  stampSymbol = "mountain";
  stampSize = 24;
  scatter = false;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private panel: HTMLElement;
  private toolbar: HTMLElement;
  private options: HTMLElement;
  private hint: HTMLElement;
  private drag: Drag | null = null;
  /** Re-attaching an orphaned override (ADR 0006): its line and the type of feature to click. */
  private reattaching: { line: number; type: string } | null = null;
  /** Points clicked so far in a drawing tool (map units). */
  private clicks: number[] = [];
  private grid: { terrain: Terrain; grid: HeightGrid } | null = null;

  constructor(private host: EditorHost, register: (el: HTMLElement | Window, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => void) {
    const el = host.mapEl; el.tabIndex = 0;
    this.panel = el.createDiv({ cls: "zyx-maps-inspector" }); this.panel.toggle(false);
    this.toolbar = el.createDiv({ cls: "zyx-maps-toolbar" });
    this.options = el.createDiv({ cls: "zyx-maps-tool-options" });
    this.hint = el.createDiv({ cls: "zyx-maps-hint" });
    this.renderToolbar();
    register(el, "pointerdown", (e: PointerEvent) => this.down(e));
    register(el, "pointermove", (e: PointerEvent) => this.move(e));
    register(el, "pointerup", (e: PointerEvent) => this.up(e));
    register(el, "keydown", (e: KeyboardEvent) => this.key(e));
    register(el, "pointerleave", () => { if (this.tool === "brush") { this.host.renderer?.setCursor(null); this.host.redraw(); } });
    register(el, "contextmenu", (e: MouseEvent) => { if (this.tool !== "select") e.preventDefault(); });
  }

  // ---- selection

  /** The selected feature in the current model (ids survive rebuilds). */
  feature(): Feature | null { return this.selected ? this.host.model()?.features.find((f) => f.id === this.selected) ?? null : null; }

  select(f: Feature | null) { this.selected = f?.id ?? null; this.showSelection(); this.renderPanel(); this.host.redraw(); }

  /** After the model changes: keep the selection if the feature still exists. */
  refresh() {
    const f = this.feature(); if (!f) this.selected = null; this.showSelection(); this.renderPanel();
    if (this.isCity() !== this.cityTools) { this.cityTools = this.isCity(); this.renderToolbar(); } // streets and walls on city maps
  }
  private cityTools = false;

  /** Point handles show on a selected line or area when its points are far enough apart on screen. */
  private handlesFor(f: Feature | null): boolean {
    if (!f || (f.kind !== "line" && f.kind !== "area" && f.kind !== "points") || f.section === "inherited" || f.locked) return false;
    // any length of outline: handles show once its points are 10 px apart, and only those in view are drawn
    const n = f.points.length / 2;
    if (f.kind === "points") return true; // each symbol can be dragged or Alt-clicked away
    let len = 0; for (let i = 2; i < f.points.length; i += 2) len += Math.hypot(f.points[i] - f.points[i - 2], f.points[i + 1] - f.points[i - 1]);
    return (len / Math.max(1, n - 1)) * this.host.cam.scale >= 10;
  }
  private showSelection(f = this.feature(), dx = 0, dy = 0) { this.host.renderer?.setSelection(f, dx, dy, this.handlesFor(f)); }

  /** Called by the view after zooming: handles appear and disappear with scale. */
  zoomed() { if (this.selected) this.showSelection(); }

  // ---- tools

  /** Step 1 of a map (ADR 0009, issue #10): nothing is edited yet, so the toolbar is hidden and the map can only be
   * looked at, panned and zoomed; Ctrl+Z and Ctrl+Y still work (they undo a new world or a changed option). */
  private viewOnly = false;
  setViewOnly(on: boolean) {
    if (on === this.viewOnly) return;
    this.viewOnly = on;
    if (on) { this.setTool("select"); this.select(null); }
    this.toolbar.toggle(!on); this.options.toggle(!on && this.tool !== "select");
  }
  get isViewOnly() { return this.viewOnly; }

  setTool(t: Tool) {
    this.tool = t; this.cancelDraft(); this.host.renderer?.setCursor(null);
    if (t !== "select") this.select(null);
    this.renderToolbar(); this.host.mapEl.focus({ preventScroll: true });
  }

  private renderToolbar() {
    const tb = this.toolbar; tb.empty();
    const city = this.isCity();
    const tools: [Tool, string, string][] = [["select", "mouse-pointer-2", "Select and move (V)"], ["river", "waves", "Draw a river (R)"], ["road", "route", city ? "Draw a street (O)" : "Draw a road (O)"], ["border", city ? "brick-wall" : "spline", city ? "Draw a wall (D)" : "Draw a border (D)"], ["label", "type", "Place a label (L)"], ["brush", "brush", "Paint land, water, forest or districts (B)"], ["stamp", "mountain", "Place mountains, hills, trees and other symbols (S)"], ["submap", "square-dashed", "Make a sub-map of an area (M)"], ["journey", "footprints", "Draw a journey through places (J)"]];
    for (const [t, icon, title] of tools) {
      const b = tb.createEl("button", { cls: "clickable-icon" + (this.tool === t ? " is-active" : ""), attr: { "aria-label": title, title } });
      setIcon(b, icon); b.onclick = () => this.setTool(t);
    }
    const o = this.options; o.empty(); o.toggle(this.tool !== "select");
    if (this.tool === "river") {
      const l = o.createEl("label"); const cb = l.createEl("input", { type: "checkbox" }); cb.checked = this.flowDownhill;
      l.appendText(" Flow downhill"); l.title = "Click a source: the river runs down the terrain to the sea.";
      cb.onchange = () => { this.flowDownhill = cb.checked; this.hint.setText(this.hintText()); };
    }
    if (this.tool === "road") {
      const kinds = city ? STREET_KINDS : ROAD_KINDS; if (!kinds.includes(this.roadKind)) this.roadKind = kinds[0];
      const s = o.createEl("select"); for (const k of kinds) s.createEl("option", { text: k.replace("-", " "), value: k }).selected = k === this.roadKind;
      s.onchange = () => { this.roadKind = s.value; this.host.mapEl.focus(); };
    }
    if (this.tool === "border" && !city) {
      const s = o.createEl("select"); for (const k of BORDER_KINDS) s.createEl("option", { text: k, value: k }).selected = k === this.borderKind;
      s.onchange = () => { this.borderKind = s.value; this.host.mapEl.focus(); };
    }
    if (this.tool === "journey") {
      const l = o.createEl("label"); l.appendText("Who ");
      const who = l.createEl("input", { type: "text", value: this.who, attr: { placeholder: "a character", size: "14" } });
      who.addEventListener("input", () => { this.who = who.value; }); who.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") this.host.mapEl.focus(); });
    }
    o.toggle(this.tool !== "select" && this.tool !== "label" && this.tool !== "submap" && !(this.tool === "border" && city));
    if (this.tool === "brush") {
      const s = o.createEl("select"); const city = this.host.model()?.level === "city" || this.host.model()?.level === "district";
      const targets: BrushTarget[] = city ? ["land", "water", "district", "clear-district", "forest", "clear-forest"] : ["land", "water", "forest", "clear-forest", "region", "clear-region"];
      for (const k of targets) s.createEl("option", { text: BRUSH_NAMES[k], value: k }).selected = k === this.brushTarget;
      s.onchange = () => { this.brushTarget = s.value as BrushTarget; this.host.mapEl.focus(); };
      const l = o.createEl("label", { cls: "zyx-maps-brush-size" }); l.appendText(" Size ");
      const r = l.createEl("input", { type: "range", attr: { min: "4", max: "120", step: "1" } }); r.value = String(this.brushSize);
      r.oninput = () => { this.brushSize = +r.value; };
    }
    if (this.tool === "stamp") {
      const s = o.createEl("select");
      for (const k of SYMBOL_NAMES) s.createEl("option", { text: k.replace("-", " "), value: k }).selected = k === this.stampSymbol;
      const custom = this.host.customStamps();
      if (custom.length) { const grp = s.createEl("optgroup", { attr: { label: "Your stamps" } }); for (const c of custom) { const v = c.set + "/" + c.symbol; grp.createEl("option", { text: `${c.set}: ${c.symbol}`, value: v }).selected = v === this.stampSymbol; } }
      s.onchange = () => { this.stampSymbol = s.value; this.host.mapEl.focus(); };
      const l = o.createEl("label", { cls: "zyx-maps-brush-size" }); l.appendText(" Size ");
      const r = l.createEl("input", { type: "range", attr: { min: "8", max: "96", step: "1" } }); r.value = String(this.stampSize);
      r.oninput = () => { this.stampSize = +r.value; };
      const sl = o.createEl("label"); const cb = sl.createEl("input", { type: "checkbox" }); cb.checked = this.scatter; sl.appendText(" Scatter");
      sl.title = "Drag to spread symbols over an area as wide as the brush ([ and ] change it).";
      cb.onchange = () => { this.scatter = cb.checked; this.host.mapEl.focus(); };
    }
    this.hint.setText(this.hintText()); this.hint.toggle(this.tool !== "select");
  }
  private hintText() {
    if (this.tool === "river" && this.flowDownhill) return "River: click where it starts; it runs downhill to the sea.";
    if (this.isCity() && this.tool === "border") return HINTS.border.replace("Border", "Wall");
    if (this.isCity() && this.tool === "road") return HINTS.road.replace("Road", "Street");
    return HINTS[this.tool];
  }

  private isCity() { const l = this.host.model()?.level; return l === "city" || l === "district"; }

  private lineColor() { return this.tool === "road" ? 0x8a6d4b : this.tool === "border" ? 0x8a3b3b : this.tool === "label" ? 0x2b2b2b : 0x4f7fa3; }

  /** Label tool: a click places text at a point; a drag draws the curve the text follows (D6). */
  private placeLabel(points: number[], dragged: boolean) {
    let at: number[] = [points[0], points[1]];
    if (dragged && points.length >= 4) {
      const p = simplifyOpen(points, 2 / this.host.cam.scale);
      if (p.length >= 4) at = simplifyOpen(chaikinOpen(p, 2).points, 0.75 / this.host.cam.scale); // smooth, then few points
    }
    const [sx, sy] = this.host.cam.toScreen(at[Math.floor(at.length / 4) * 2], at[Math.floor(at.length / 4) * 2 + 1]);
    this.askText(sx, sy, (value) => {
      this.host.renderer?.setDraft(null); this.host.redraw();
      if (!value) return;
      const r = addLabel(this.host.text(), value, at.length === 2 ? [at[0], at[1]] : at);
      this.apply({ text: r.text }); this.selected = r.id;
    });
    if (at.length > 2) { this.host.renderer?.setDraft(at, 0x2b2b2b); this.host.redraw(); }
  }

  /** A small text box on the map at screen point (x, y). Enter accepts; Escape or an empty box cancels. */
  private askText(x: number, y: number, done: (value: string) => void) {
    const box = this.host.mapEl.createEl("input", { type: "text", cls: "zyx-maps-label-input", attr: { placeholder: "Label text" } });
    box.setCssStyles({ left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
    let finished = false;
    const finish = (v: string) => { if (finished) return; finished = true; box.remove(); this.host.mapEl.focus({ preventScroll: true }); done(v.trim()); };
    box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(box.value); } if (e.key === "Escape") finish(""); });
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    box.addEventListener("blur", () => finish(box.value));
    window.setTimeout(() => box.focus(), 0);
  }

  /** Orphaned overrides (ADR 0006, decision 4): remove one, or re-attach it by clicking a feature on the map. */
  removeOverride(line: number) { this.apply({ text: removeOverrideAt(this.host.text(), line) }); }
  startReattach(line: number, type: string) {
    this.setTool("select"); this.select(null); this.reattaching = { line, type };
    this.hint.setText(`Click the ${TYPE_NAMES[type]?.toLowerCase() ?? type} this override is for. Esc cancels.`); this.hint.toggle(true);
    this.host.mapEl.focus({ preventScroll: true });
  }
  private finishReattach(f: Feature | null) {
    const r = this.reattaching!;
    if (!f) { new Notice(`Click a generated ${TYPE_NAMES[r.type]?.toLowerCase() ?? r.type}.`); return; }
    this.reattaching = null; this.hint.toggle(false);
    const t = retargetOverride(this.host.text(), r.line, f.id, overrideAnchor(f));
    if (t) { this.apply({ text: t }); this.selected = f.id; }
  }

  /** Hovering a feature with a note asks Obsidian for a preview (shown with Ctrl/Cmd, as for links in notes). */
  private hovered: string | null = null;
  private hover(e: PointerEvent) {
    if (this.tool !== "select") return;
    const m = this.host.model(); if (!m) return; const [x, y] = this.world(e);
    const f = hitTest(m.features, x, y, 8 / this.host.cam.scale);
    const note = f?.note ?? null; this.host.mapEl.toggleClass("zyx-maps-over-note", !!note);
    if (note && note !== this.hovered) this.host.hoverNote(e, note);
    this.hovered = note;
  }

  /** The circle under the pointer: the brush, the scatter area or eraser, or a stamp's footprint. */
  private cursorRadius() { return this.tool === "stamp" && !this.scatter ? this.stampSize / 2 : this.brushSize; }

  private commitStamps(points: number[], dragged: boolean, erase: boolean) {
    const m = this.host.model(); if (!m) return; const scale = this.host.cam.scale;
    if (erase) { this.apply(eraseStamps(this.host.text(), m.features, points, (this.scatter ? this.brushSize : this.stampSize / 2) / scale)); return; }
    const size = this.stampSize / scale; const spacing = size * 0.8;
    let at: number[];
    if (!dragged) at = [points[0], points[1]];
    else if (this.scatter) {
      const existing: number[] = []; for (const f of m.features) if (f.type === "stamp") existing.push(...f.points);
      at = scatterPoints(points, this.brushSize / scale, spacing, existing);
      // scattered symbols keep to land (a lake counts as water), unless the stroke starts on water: reeds, rocks at sea
      const land = m.features.filter((f) => f.type === "landmass" && f.kind === "area"), lakes = m.features.filter((f) => f.type === "sea" && f.kind === "area");
      const onLand = (x: number, y: number) => land.some((f) => pointInPolygon(x, y, f.points)) && !lakes.some((f) => pointInPolygon(x, y, f.points));
      if (land.length && onLand(points[0], points[1])) { const k: number[] = []; for (let i = 0; i < at.length; i += 2) if (onLand(at[i], at[i + 1])) k.push(at[i], at[i + 1]); at = k; }
    } else at = resample(points, spacing); // a row along the stroke, as for a mountain range
    at = keepInside(at, m.width, m.height);
    const [set, symbol] = this.stampSymbol.includes("/") ? this.stampSymbol.split("/") : [undefined, this.stampSymbol];
    const r = addStamps(this.host.text(), m.features, symbol, set, size, at.map((v) => Math.round(v * 10) / 10));
    if ("refused" in r) { new Notice(r.refused); return; }
    this.apply({ text: r.text });
  }

  private brushPreview(points: number[], alt?: boolean) {
    const target = alt ? OPPOSITE[this.brushTarget] : this.brushTarget;
    this.host.renderer?.setDraft(points, BRUSH_COLOR[target], this.brushSize / this.host.cam.scale); this.host.redraw();
  }

  // ---- journeys (M5, O4)
  /** Who travels, for new journeys (kept while the view is open). */
  who = "";
  private journey: { name: string; x: number; y: number; f: Feature | null }[] = [];

  /** A click on the journey's next stop: a settlement or marker under the pointer, or a new marker there. */
  private journeyClick(x: number, y: number) {
    const m = this.host.model(); if (!m) return;
    const places = m.features.filter((f) => f.kind === "point" && (f.type === "settlement" || f.type === "marker" || f.type === "building") && !f.hidden);
    const hit = hitTest(places, x, y, 10 / this.host.cam.scale);
    this.journey.push(hit ? { name: hit.id, x: hit.points[0], y: hit.points[1], f: hit } : { name: "", x, y, f: null });
    const pts = this.journey.flatMap((s) => [s.x, s.y]);
    this.host.renderer?.setDraft(pts.length >= 4 ? pts : [x, y, x, y], 0xb0306a); this.host.redraw();
  }

  private finishJourney() {
    const stops = this.journey; this.journey = []; this.cancelDraft();
    if (stops.length < 2) { if (stops.length) new Notice("A journey needs at least two stops."); return; }
    if (!this.who.trim()) { new Notice("Say who travels: type a name in Who, then draw the journey again."); return; }
    let t = this.host.text(); const named: { name: string; x: number; y: number }[] = [];
    for (const s of stops) {
      if (s.f && s.f.section === "generated") { // a generated place is kept as hand-drawn, so the journey's stop is stable
        const k = keepAsDrawn(t, s.f); if ("refused" in k) { new Notice(k.refused); return; }
        t = k.text; named.push({ name: k.id, x: s.x, y: s.y }); continue;
      }
      if (s.f) { named.push({ name: s.f.id, x: s.x, y: s.y }); continue; }
      const id = freeId(t, "stop"); const r = (v: number) => Math.round(v * 10) / 10;
      t = addToLayer(t, "journeys", [`${id} is marker(icon=pin, x=${r(s.x)}, y=${r(s.y)})`]); named.push({ name: id, x: s.x, y: s.y });
    }
    const id = freeId(t, "journey");
    t = addToLayer(t, "journeys", routeStatement(id, this.who.trim(), named));
    this.apply({ text: t }); this.selected = id;
  }

  private cancelDraft() {
    this.journey = []; this.clicks = []; this.host.renderer?.setDraft(null); this.host.redraw(); }

  /** Finish a line drawn by clicking points (Enter or double-click). */
  finishDraft() {
    if (this.tool === "journey") { this.finishJourney(); return; }
    if (this.clicks.length >= 4) this.commitLine(this.clicks);
    this.cancelDraft();
  }

  private commitLine(points: number[]) {
    const p = simplifyOpen(points, 1.5 / this.host.cam.scale);
    if (p.length < 4) return;
    const wall = this.tool === "border" && this.isCity(); // on city and district maps the border tool draws walls
    const attrs: [string, string][] = this.tool === "road" ? [["kind", this.roadKind]] : this.tool === "border" && !wall ? [["kind", this.borderKind]] : [];
    const r = addLine(this.host.text(), wall ? "wall" : this.tool === "road" || this.tool === "border" ? this.tool : "river", p, attrs);
    this.apply({ text: r.text }); this.selected = r.id;
  }

  private riverFrom(x: number, y: number) {
    const t = this.host.model()?.terrain; const m = this.host.model();
    if (!t || !m) { new Notice("Flow downhill needs the generated terrain; wait for generation to finish."); return; }
    if (this.grid?.terrain !== t) this.grid = { terrain: t, grid: heightGrid(t, m.width, m.height) };
    const path = downhillPath(this.grid.grid, x, y);
    if (path.length < 6) { new Notice("Click on land: water runs from there to the sea."); return; }
    // simplified, then smoothed like generated rivers: the grid path alone looks jagged
    const r = addLine(this.host.text(), "river", chaikinOpen(simplifyOpen(path, this.grid.grid.cell * 0.4), 2).points);
    this.apply({ text: r.text }); this.selected = r.id;
  }

  // ---- pointer

  private world(e: PointerEvent): [number, number] { const b = this.host.mapEl.getBoundingClientRect(); return this.host.cam.toWorld(e.clientX - b.left, e.clientY - b.top); }

  /** The point of the selected feature under the pointer, if its handles show. */
  private vertexAt(e: PointerEvent): number {
    const f = this.feature(); if (!f || !this.handlesFor(f)) return -1;
    const b = this.host.mapEl.getBoundingClientRect(); const cam = this.host.cam;
    let best = -1, bd = 7 * 7;
    for (let i = 0; i < f.points.length; i += 2) { const [sx, sy] = cam.toScreen(f.points[i], f.points[i + 1]); const d = (sx - (e.clientX - b.left)) ** 2 + (sy - (e.clientY - b.top)) ** 2; if (d < bd) { bd = d; best = i / 2; } }
    return best;
  }

  private down(e: PointerEvent) {
    // the inspector, toolbar and text box sit on the map: a press there is for them, not the map
    // (it used to clear the selection first, so the inspector's buttons lost their feature)
    if ((e.target as HTMLElement).closest?.(".zyx-maps-inspector, .zyx-maps-toolbar, .zyx-maps-tool-options, .zyx-maps-label-input, .zyx-maps-submap-outline, .zyx-maps-crumbs")) return;
    this.host.mapEl.focus({ preventScroll: true });
    this.host.mapEl.setPointerCapture(e.pointerId);
    const base = { sx: e.clientX, sy: e.clientY, moved: false };
    if (e.button !== 0 || this.viewOnly) { this.drag = { mode: "pan", ...base, hit: null }; return; }
    const [wx, wy] = this.world(e);
    if (this.tool === "brush") { this.drag = { mode: "stroke", ...base, points: [wx, wy], alt: e.altKey }; this.brushPreview([wx, wy], e.altKey); return; }
    if (this.tool === "journey") { this.journeyClick(wx, wy); return; }
    if (this.tool === "submap") { this.drag = { mode: "stroke", ...base, points: [wx, wy] }; return; }
    if (this.tool === "stamp" || this.tool === "label") { this.drag = { mode: "stroke", ...base, points: [wx, wy], alt: e.altKey }; return; }
    if (this.tool !== "select") {
      if (this.tool === "river" && this.flowDownhill) { this.riverFrom(wx, wy); return; }
      this.drag = { mode: "stroke", ...base, points: [wx, wy] }; return;
    }
    if ((e.ctrlKey || e.metaKey) && this.tool === "select") { // Ctrl/Cmd-click on a feature with a note opens it
      const m0 = this.host.model(); const hit0 = m0 ? hitTest(m0.features, wx, wy, 8 / this.host.cam.scale) : null;
      if (hit0?.note) { this.drag = null; this.host.openNote(hit0.note, true); return; }
    }
    const v = this.vertexAt(e);
    if (v >= 0) {
      if (e.altKey) { const f = this.feature()!; this.apply(removeVertex(this.host.text(), f, v)); return; }
      this.drag = { mode: "vertex", ...base, index: v, x: wx, y: wy }; return;
    }
    const m = this.host.model();
    if (this.reattaching) { this.finishReattach(m ? hitTest(m.features.filter((f) => f.type === this.reattaching!.type && f.section === "generated"), wx, wy, 8 / this.host.cam.scale) : null); return; }
    const hit = m ? hitTest(m.features, wx, wy, 8 / this.host.cam.scale) : null;
    if (hit && hit.id === this.selected) this.drag = { mode: "move", ...base, wx, wy, dx: 0, dy: 0 };
    else this.drag = { mode: "pan", ...base, hit };
  }

  private move(e: PointerEvent) {
    if (this.tool === "brush" || this.tool === "stamp") { const [x, y] = this.world(e); this.host.renderer?.setCursor([x, y, this.cursorRadius() / this.host.cam.scale]); if (!this.drag) this.host.redraw(); }
    const d = this.drag; if (!d) { this.hover(e); return; }
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true;
    if (d.mode === "stroke") {
      const [x, y] = this.world(e); const p = d.points; const last = this.host.cam.toScreen(p[p.length - 2], p[p.length - 1]);
      const b = this.host.mapEl.getBoundingClientRect();
      if (Math.hypot(last[0] - (e.clientX - b.left), last[1] - (e.clientY - b.top)) > 3) p.push(x, y);
      if (this.tool === "brush") { this.brushPreview(p, d.alt); return; }
      if (this.tool === "submap") { const r = rectOf(p[0], p[1], x, y); this.host.renderer?.setDraft([r[0], r[1], r[0] + r[2], r[1], r[0] + r[2], r[1] + r[3], r[0], r[1] + r[3], r[0], r[1]], 0xb0306a); this.host.redraw(); return; }
      if (this.tool === "stamp") { if (d.moved) { this.host.renderer?.setDraft(p, d.alt ? 0xc9b98f : 0x7a6a58, (d.alt || this.scatter ? this.cursorRadius() : this.stampSize / 4) / this.host.cam.scale); this.host.redraw(); } return; }
      if (d.moved) { this.host.renderer?.setDraft(p, this.lineColor()); this.host.redraw(); }
      return;
    }
    if (!d.moved) return;
    if (d.mode === "pan") { this.host.cam.panBy(e.movementX, e.movementY); this.host.panned(); this.host.redraw(); return; }
    const [wx, wy] = this.world(e);
    if (d.mode === "move") { d.dx = wx - d.wx; d.dy = wy - d.wy; this.showSelection(this.feature(), d.dx, d.dy); }
    if (d.mode === "vertex") { d.x = wx; d.y = wy; const f = this.feature(); if (f) { const p = f.points.slice(); p[d.index * 2] = wx; p[d.index * 2 + 1] = wy; this.showSelection({ ...f, points: p }); } }
    this.host.redraw();
  }

  private up(e: PointerEvent) {
    const d = this.drag; this.drag = null; if (!d) return;
    if (d.mode === "stroke" && this.tool === "submap") {
      this.host.renderer?.setDraft(null); this.host.redraw();
      const m = this.host.model(); const p = d.points; if (!m || !d.moved) return;
      let [x, y, w, h] = rectOf(p[0], p[1], p[p.length - 2], p[p.length - 1]);
      x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, m.width - x); h = Math.min(h, m.height - y); // inside the map
      if (w * this.host.cam.scale < 12 || h * this.host.cam.scale < 12) { new Notice("Drag a larger rectangle for the sub-map."); return; }
      this.host.createSubmap([x, y, w, h]); return;
    }
    if (d.mode === "stroke" && this.tool === "label") { this.placeLabel(d.points, d.moved); return; }
    if (d.mode === "stroke" && this.tool === "stamp") { this.host.renderer?.setDraft(null); this.commitStamps(d.points, d.moved, !!d.alt); return; }
    if (d.mode === "stroke" && this.tool === "brush") {
      this.host.renderer?.setDraft(null);
      const m = this.host.model(); if (!m) return;
      const target = d.alt ? OPPOSITE[this.brushTarget] : this.brushTarget;
      this.apply(paintFeatures(this.host.text(), m.features, target, d.points, this.brushSize / this.host.cam.scale, [m.width, m.height]));
      return;
    }
    if (d.mode === "stroke") {
      if (d.moved && d.points.length >= 4) { this.commitLine(d.points); this.cancelDraft(); return; } // a freehand stroke
      this.clicks.push(d.points[0], d.points[1]); // a click: one more point of the line
      this.host.renderer?.setDraft(this.clicks.length >= 4 ? this.clicks : null, this.lineColor()); this.host.redraw();
      return;
    }
    if (d.mode === "pan") { if (!d.moved && e2select(this.tool)) this.select(d.hit); return; }
    if (!d.moved) return;
    const f = this.feature(); if (!f) return;
    // land carries what is on it; Alt moves the outline only
    if (d.mode === "move") this.apply(f.type === "landmass" && f.kind === "area" && !e.altKey ? moveLand(this.host.text(), f, this.host.model()?.features ?? [], d.dx, d.dy) : moveFeature(this.host.text(), f, d.dx, d.dy));
    if (d.mode === "vertex") this.apply(moveVertex(this.host.text(), f, d.index, d.x, d.y));
  }

  private key(e: KeyboardEvent) {
    const tag = (e.target as Partial<Element> | null)?.tagName; if (tag === "INPUT" || tag === "SELECT") return; // typing in a field (by tag name: instanceof fails for popout windows)
    const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); this.undo(); return; }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); this.redo(); return; }
    if (mod) return;
    if (this.viewOnly) return; // step 1: no tools
    if (e.key === "Escape" && this.reattaching) { this.reattaching = null; this.hint.toggle(false); return; }
    if (e.key === "Escape") { if (this.clicks.length) this.cancelDraft(); else if (this.tool !== "select") this.setTool("select"); else this.select(null); return; }
    if (e.key === "Enter" && this.tool !== "select") { e.preventDefault(); this.finishDraft(); return; }
    if (k === "v") return this.setTool("select");
    if (k === "r") return this.setTool("river");
    if (k === "o") return this.setTool("road");
    if (k === "b") return this.setTool("brush");
    if (k === "s") return this.setTool("stamp");
    if (k === "d") return this.setTool("border");
    if (k === "l") return this.setTool("label");
    if (k === "m") return this.setTool("submap");
    if (k === "j") return this.setTool("journey");
    if ((this.tool === "brush" || this.tool === "stamp") && (e.key === "[" || e.key === "]")) { this.brushSize = Math.max(4, Math.min(120, Math.round(this.brushSize * (e.key === "]" ? 1.25 : 0.8)))); this.renderToolbar(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && this.feature()) { e.preventDefault(); this.deleteSelected(); }
  }

  // ---- edits and history

  /** Apply an edit: save the old text for undo. A refused edit shows why. */
  apply(r: EditResult) {
    if ("refused" in r) { new Notice(r.refused); this.showSelection(); this.host.redraw(); return; }
    const before = this.host.text(); if (r.text === before) { this.showSelection(); this.host.redraw(); return; }
    this.undoStack.push(before); if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.host.setText(r.text);
  }
  /** Another file was opened in this view: forget its selection and history. */
  reset() { this.selected = null; this.undoStack = []; this.redoStack = []; this.reattaching = null; this.tool = "select"; this.cancelDraft(); this.host.renderer?.setSelection(null); this.host.renderer?.setCursor(null); this.renderToolbar(); this.renderPanel(); }
  undo() { const prev = this.undoStack.pop(); if (prev === undefined) return; this.redoStack.push(this.host.text()); this.host.setText(prev); }
  redo() { const next = this.redoStack.pop(); if (next === undefined) return; this.undoStack.push(this.host.text()); this.host.setText(next); }

  deleteSelected() { const f = this.feature(); if (!f) return; this.apply(deleteFeatureOnMap(this.host.text(), f)); this.selected = null; this.refresh(); }

  private renderPanel() {
    // the panel is drawn again after each edit: keys must keep reaching the map (B, V, Esc...) when what had focus goes
    const hadFocus = this.panel.contains(activeDocument.activeElement);
    const p = this.panel; p.empty(); const f = this.feature();
    if (hadFocus) this.host.mapEl.focus({ preventScroll: true });
    p.toggle(!!f); if (!f) return;
    const head = p.createDiv({ cls: "zyx-maps-inspector-head" });
    head.createSpan({ text: TYPE_NAMES[f.type] ?? f.type });
    const kind = f.attrs.kind ? ` · ${f.attrs.kind.replace("-", " ")}` : "";
    head.createSpan({ cls: "zyx-maps-muted", text: kind + (f.section === "generated" ? " · generated" : f.section === "inherited" ? " · from the parent map" : "") });
    const close = head.createSpan({ cls: "zyx-maps-inspector-close" }); setIcon(close, "x"); close.onclick = () => this.select(null);
    const readOnly = f.section === "inherited" || !!f.locked;
    const name = p.createEl("input", { type: "text", value: f.label, placeholder: "Name" }); name.disabled = readOnly;
    const commitName = () => { if (name.value.trim() && name.value !== f.label) this.apply(renameFeature(this.host.text(), f, name.value.trim())); };
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commitName(); this.host.mapEl.focus(); } e.stopPropagation(); });
    name.addEventListener("blur", commitName);
    const rankRow = p.createDiv({ cls: "zyx-maps-inspector-row" });
    rankRow.createSpan({ text: "Shown from rank" });
    const rank = rankRow.createEl("select"); rank.disabled = readOnly;
    for (let r = 1; r <= 5; r++) rank.createEl("option", { text: String(r), value: String(r) }).selected = r === f.rank;
    rank.onchange = () => this.apply(rerankFeature(this.host.text(), f, +rank.value));
    // the feature's note (O3): open it, preview it, link one, unlink it
    const noteRow = p.createDiv({ cls: "zyx-maps-inspector-row zyx-maps-note-row" });
    noteRow.createSpan({ text: "Note" });
    if (f.note) {
      const note = f.note; const a = noteRow.createEl("a", { text: note, cls: "internal-link" + (this.host.noteExists(note) ? "" : " is-unresolved"), attr: { href: "#", title: "Open the note (Ctrl-click: in a new tab)" } });
      a.onclick = (e) => { e.preventDefault(); this.host.openNote(note, e.ctrlKey || e.metaKey); };
      a.addEventListener("mouseover", (e) => this.host.hoverNote(e, note));
      if (!readOnly) { const x = noteRow.createSpan({ cls: "zyx-maps-note-unlink", attr: { title: "Unlink the note" } }); setIcon(x, "x"); x.onclick = () => this.apply(setNote(this.host.text(), f, null)); }
    } else if (!readOnly) { const b = noteRow.createEl("button", { text: "Link a note…" }); b.onclick = () => this.host.pickNote(f); }
    else noteRow.createSpan({ cls: "zyx-maps-muted", text: "none" });
    if (f.section === "generated") p.createDiv({ cls: "zyx-maps-muted zyx-maps-inspector-note", text: "Generated: your changes are saved as overrides, short lines at the end of the text." });
    if (f.locked) p.createDiv({ cls: "zyx-maps-muted zyx-maps-inspector-note", text: `In the locked layer ${f.layer}: unlock it in the text to change it.` });
    if (this.handlesFor(f)) p.createDiv({ cls: "zyx-maps-muted zyx-maps-inspector-note", text: "Drag a point to move it; Alt-click a point to remove it." });
    else if ((f.kind === "line" || f.kind === "area") && f.section !== "inherited" && !f.locked) p.createDiv({ cls: "zyx-maps-muted zyx-maps-inspector-note", text: "Zoom in close to see its points: then drag one to move it, or Alt-click it to remove it." });
    const buttons = p.createDiv({ cls: "zyx-maps-inspector-row" });
    if (!readOnly) { const del = buttons.createEl("button", { text: "Delete" }); del.onclick = () => this.deleteSelected(); }
    if (f.section === "generated") {
      const keep = buttons.createEl("button", { text: "Keep as hand-drawn", attr: { title: "Write it into the text as your own feature, with all its points: you, or an AI assistant, can then read and change it there." } });
      keep.onclick = () => { const r = keepAsDrawn(this.host.text(), f); if ("refused" in r) { new Notice(r.refused); return; } this.apply({ text: r.text }); this.selected = r.id; };
    }
    if (f.line > 0) { const go = buttons.createEl("button", { text: "Show in text" }); go.onclick = () => this.host.goToLine(f.line); }
  }
}

const e2select = (t: Tool) => t === "select";

/** Points every `step` map units along a path, starting at its first point. */
function resample(p: number[], step: number): number[] {
  const out = [p[0], p[1]]; let carry = 0;
  for (let i = 2; i + 1 < p.length; i += 2) {
    const ax = p[i - 2], ay = p[i - 1], bx = p[i], by = p[i + 1]; const L = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    for (; t <= L; t += step) out.push(ax + ((bx - ax) * t) / L, ay + ((by - ay) * t) / L);
    carry = L - (t - step);
  }
  return out;
}
/** Only the points inside the map. */
function keepInside(p: number[], w: number, h: number): number[] {
  const out: number[] = []; for (let i = 0; i < p.length; i += 2) if (p[i] >= 0 && p[i] <= w && p[i + 1] >= 0 && p[i + 1] <= h) out.push(p[i], p[i + 1]);
  return out;
}

/** The rectangle between two corners: x, y, width, height. */
function rectOf(ax: number, ay: number, bx: number, by: number): [number, number, number, number] {
  return [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
}
