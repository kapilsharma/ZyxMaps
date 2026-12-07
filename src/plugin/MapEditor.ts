// Map editing in the view (M3 slice 3.1): select, drag to move, rename, re-rank, delete, undo and redo.
// Every change is a text edit made by the engine (ADR 0002, 0006); this class only turns gestures into
// those edits and keeps the undo history. Dragging on empty map pans, as before.
import { Notice, setIcon } from "obsidian";
import type { Feature, MapModel } from "../engine/model/map.ts";
import { hitTest } from "../engine/geometry/hit.ts";
import { deleteFeatureOnMap, moveFeature, renameFeature, rerankFeature, type EditResult } from "../engine/format/featureEdit.ts";
import type { Camera } from "../renderer/camera.ts";
import type { PixiRenderer } from "../renderer/pixi.ts";

/** What the editor needs from the view. */
export interface EditorHost {
  readonly mapEl: HTMLElement;
  readonly cam: Camera;
  readonly renderer: PixiRenderer | null;
  model(): MapModel | null;
  text(): string;
  /** Replace the text (saved, re-parsed, regenerated if needed). */
  setText(next: string): void;
  redraw(): void;
  goToLine(line: number): void;
  panned(): void;
}

const TYPE_NAMES: Record<string, string> = { landmass: "Landmass", sea: "Water", river: "River", "mountain-range": "Mountain range", forest: "Forest", settlement: "Settlement", road: "Road", label: "Label", marker: "Marker", district: "District", wall: "Wall", building: "Building", route: "Route" };

export class MapEditor {
  selected: string | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private panel: HTMLElement;
  private drag: { mode: "pan" | "move"; sx: number; sy: number; wx: number; wy: number; moved: boolean; hit: Feature | null; dx: number; dy: number } | null = null;

  constructor(private host: EditorHost, register: (el: HTMLElement | Window, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => void) {
    const el = host.mapEl; el.tabIndex = 0;
    this.panel = el.createDiv({ cls: "zyx-maps-inspector" }); this.panel.toggle(false);
    register(el, "pointerdown", (e: PointerEvent) => this.down(e));
    register(el, "pointermove", (e: PointerEvent) => this.move(e));
    register(el, "pointerup", (e: PointerEvent) => this.up(e));
    register(el, "keydown", (e: KeyboardEvent) => this.key(e));
  }

  /** The selected feature in the current model (ids survive rebuilds). */
  feature(): Feature | null { return this.selected ? this.host.model()?.features.find((f) => f.id === this.selected) ?? null : null; }

  select(f: Feature | null) {
    this.selected = f?.id ?? null;
    this.host.renderer?.setSelection(f); this.renderPanel(); this.host.redraw();
  }

  /** After the model changes: keep the selection if the feature still exists. */
  refresh() { const f = this.feature(); if (!f) this.selected = null; this.host.renderer?.setSelection(f); this.renderPanel(); }

  private world(e: PointerEvent): [number, number] { const b = this.host.mapEl.getBoundingClientRect(); return this.host.cam.toWorld(e.clientX - b.left, e.clientY - b.top); }

  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    this.host.mapEl.focus({ preventScroll: true });
    this.host.mapEl.setPointerCapture(e.pointerId);
    const [wx, wy] = this.world(e); const m = this.host.model();
    const hit = m ? hitTest(m.features.filter((f) => f.type !== "landmass" || f.section !== "inherited"), wx, wy, 8 / this.host.cam.scale) : null;
    const onSelected = hit && hit.id === this.selected;
    this.drag = { mode: onSelected ? "move" : "pan", sx: e.clientX, sy: e.clientY, wx, wy, moved: false, hit, dx: 0, dy: 0 };
  }

  private move(e: PointerEvent) {
    const d = this.drag; if (!d) return;
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true;
    if (!d.moved) return;
    if (d.mode === "pan") { this.host.cam.panBy(e.movementX, e.movementY); this.host.panned(); this.host.redraw(); return; }
    const [wx, wy] = this.world(e); d.dx = wx - d.wx; d.dy = wy - d.wy;
    this.host.renderer?.setSelection(this.feature(), d.dx, d.dy); this.host.redraw();
  }

  private up(_e: PointerEvent) {
    const d = this.drag; this.drag = null; if (!d) return;
    if (!d.moved) { this.select(d.hit); return; } // a click selects (or clears)
    if (d.mode === "move") {
      const f = this.feature(); if (!f) return;
      this.apply(moveFeature(this.host.text(), f, d.dx, d.dy));
    }
  }

  private key(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); this.undo(); return; }
    if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); this.redo(); return; }
    if (e.key === "Escape") { this.select(null); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && this.feature() && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); this.deleteSelected(); }
  }

  /** Apply an edit: save the old text for undo. A refused edit shows why. */
  apply(r: EditResult) {
    if ("refused" in r) { new Notice(r.refused); this.host.renderer?.setSelection(this.feature()); this.host.redraw(); return; }
    const before = this.host.text(); if (r.text === before) { this.host.renderer?.setSelection(this.feature()); this.host.redraw(); return; }
    this.undoStack.push(before); if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.host.setText(r.text);
  }
  /** Another file was opened in this view: forget its selection and history. */
  reset() { this.selected = null; this.undoStack = []; this.redoStack = []; this.host.renderer?.setSelection(null); this.renderPanel(); }
  undo() { const prev = this.undoStack.pop(); if (prev === undefined) return; this.redoStack.push(this.host.text()); this.host.setText(prev); }
  redo() { const next = this.redoStack.pop(); if (next === undefined) return; this.undoStack.push(this.host.text()); this.host.setText(next); }

  deleteSelected() { const f = this.feature(); if (!f) return; this.apply(deleteFeatureOnMap(this.host.text(), f)); this.selected = null; this.refresh(); }

  private renderPanel() {
    const p = this.panel; p.empty(); const f = this.feature();
    p.toggle(!!f); if (!f) return;
    const head = p.createDiv({ cls: "zyx-maps-inspector-head" });
    head.createSpan({ text: TYPE_NAMES[f.type] ?? f.type });
    const kind = f.attrs.kind ? ` · ${f.attrs.kind}` : "";
    head.createSpan({ cls: "zyx-maps-muted", text: kind + (f.section === "generated" ? " · generated" : f.section === "inherited" ? " · from the parent map" : "") });
    const close = head.createSpan({ cls: "zyx-maps-inspector-close" }); setIcon(close, "x"); close.onclick = () => this.select(null);
    const readOnly = f.section === "inherited";
    const name = p.createEl("input", { type: "text", value: f.label, placeholder: "Name" }); name.disabled = readOnly;
    const commitName = () => { if (name.value.trim() && name.value !== f.label) this.apply(renameFeature(this.host.text(), f, name.value.trim())); };
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commitName(); this.host.mapEl.focus(); } e.stopPropagation(); });
    name.addEventListener("blur", commitName);
    const rankRow = p.createDiv({ cls: "zyx-maps-inspector-row" });
    rankRow.createSpan({ text: "Shown from rank" });
    const rank = rankRow.createEl("select"); rank.disabled = readOnly;
    for (let r = 1; r <= 5; r++) rank.createEl("option", { text: String(r), value: String(r) }).selected = r === f.rank;
    rank.onchange = () => this.apply(rerankFeature(this.host.text(), f, +rank.value));
    if (f.section === "generated") p.createDiv({ cls: "zyx-maps-muted zyx-maps-inspector-note", text: "Generated: your changes are saved as overrides, and kept when the map is generated again." });
    const buttons = p.createDiv({ cls: "zyx-maps-inspector-row" });
    if (!readOnly) { const del = buttons.createEl("button", { text: "Delete" }); del.onclick = () => this.deleteSelected(); }
    if (f.line > 0) { const go = buttons.createEl("button", { text: "Show in text" }); go.onclick = () => this.host.goToLine(f.line); }
  }
}
