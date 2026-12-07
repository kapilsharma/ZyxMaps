// The Zyx Maps view for .zyxm files (O1): the map drawn with PixiJS, a source mode for the text,
// and the list of problems. Every change is a change to the text (ADR 0002, 0006).
import { Notice, TextFileView, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { check, formatProblems } from "../engine/format/validator.ts";
import type { Problem } from "../engine/format/ast.ts";
import { buildModel, type MapModel } from "../engine/model/map.ts";
import { generate, withGenerated } from "../engine/generate/pipeline.ts";
import { renderSvg } from "../engine/export/svg.ts";
import { resolveMapLink } from "../engine/project.ts";
import { Camera, ZoomInput } from "../renderer/camera.ts";
import { PixiRenderer } from "../renderer/pixi.ts";

export const MAP_VIEW = "zyx-maps-map";

export class MapView extends TextFileView {
  model: MapModel | null = null;
  problems: Problem[] = [];
  mode: "map" | "source" = "map";
  cam = new Camera();
  renderer: PixiRenderer | null = null;
  private mapEl!: HTMLElement; private sourceEl!: HTMLElement; private problemsEl!: HTMLElement;
  private editor: EditorView | null = null;
  private zoom!: ZoomInput;
  private raf = 0; private dirty = true; private fitted = false; private mounting: Promise<void> | null = null;
  private rebuildTimer = 0;
  /** Set once the user pans or zooms; until then the map re-fits when the pane changes size. */
  private userMoved = false;
  genMs = 0;
  private emptyEl!: HTMLElement;

  constructor(leaf: WorkspaceLeaf) { super(leaf); }
  getViewType() { return MAP_VIEW; }
  getIcon() { return "map"; }
  getDisplayText() { return this.file?.basename ?? "Map"; }

  async onOpen() {
    this.contentEl.addClass("zyx-maps-view");
    this.mapEl = this.contentEl.createDiv("zyx-maps-map");
    this.sourceEl = this.contentEl.createDiv("zyx-maps-source");
    this.problemsEl = this.contentEl.createDiv("zyx-maps-problems");
    this.emptyEl = this.mapEl.createDiv({ cls: "zyx-maps-empty", text: "Nothing is drawn on this map yet. Open the text with the </> button to add features; generation from the seed and intent comes with M2." });
    this.emptyEl.toggle(false);
    // The pane can be hidden or still sizing when the view opens (tabs restored at startup, splits).
    // Watch its real size: mount the renderer once it has one, and keep the canvas in step.
    const ro = new ResizeObserver(() => { if (this.mode === "map") { void this.ensureRenderer().then(() => this.onResize()); } });
    ro.observe(this.mapEl); this.register(() => ro.disconnect());
    this.addAction("download", "Export as SVG", () => void this.exportSvg());
    this.addAction("code-2", "Show the text (source mode)", () => this.setMode(this.mode === "map" ? "source" : "map"));
    this.zoom = new ZoomInput(this.cam, () => (this.dirty = true));
    this.registerDomEvent(this.mapEl, "wheel", (e: WheelEvent) => { this.userMoved = true; this.zoom.wheel(e, this.mapEl.getBoundingClientRect()); }, { passive: false } as AddEventListenerOptions);
    let drag: { id: number } | null = null;
    this.registerDomEvent(this.mapEl, "pointerdown", (e: PointerEvent) => { this.mapEl.setPointerCapture(e.pointerId); drag = { id: e.pointerId }; });
    this.registerDomEvent(this.mapEl, "pointermove", (e: PointerEvent) => { if (drag) { this.userMoved = true; this.cam.panBy(e.movementX, e.movementY); this.dirty = true; } });
    this.registerDomEvent(this.mapEl, "pointerup", () => (drag = null));
    this.registerDomEvent(this.mapEl, "dblclick", () => { this.userMoved = false; this.fit(); });
    // A3: reload when the file changes outside this view (another editor, an AI agent, git)
    this.registerEvent(this.app.vault.on("modify", async (f) => {
      if (f !== this.file) return;
      const text = await this.app.vault.read(f as TFile);
      if (text !== this.data) this.setViewData(text, false);
    }));
    this.setMode("map");
    this.loop();
  }

  async onClose() { cancelAnimationFrame(this.raf); window.clearTimeout(this.rebuildTimer); this.editor?.destroy(); this.renderer?.destroy(); this.renderer = null; }

  getViewData() { return this.data; }
  setViewData(data: string, clear: boolean) {
    this.data = data;
    if (clear) { this.fitted = false; this.userMoved = false; }
    if (this.editor && this.editor.state.doc.toString() !== data) this.editor.dispatch({ changes: { from: 0, to: this.editor.state.doc.length, insert: data } });
    this.rebuild();
  }
  clear() { this.data = ""; this.model = null; }

  /** Parse, validate and build the model. A file with errors keeps showing what can still be drawn. */
  rebuild() {
    const paths = this.app.vault.getFiles().map((f) => f.path);
    const here = this.file?.path ?? "";
    const r = check(this.data, { resolveMap: (t) => resolveMapLink(t, here, paths).result });
    this.problems = r.problems;
    this.model = buildModel(r.doc);
    // M2: generate on the main thread for now; a worker and a cache come in slice 2.7
    if (this.model.level === "world" || this.model.level === "region") {
      try { const t0 = performance.now(); const gen = generate(this.model); this.model = withGenerated(this.model, gen); this.genMs = performance.now() - t0; }
      catch (e) { console.error("Zyx Maps: generation failed", e); this.problems.push({ line: 1, col: 1, severity: "warning", code: "ZYXM900", message: `Generation failed: ${(e as Error).message}` }); }
    }
    this.renderProblems();
    this.emptyEl.toggle(!this.model.features.some((f) => f.kind !== "none"));
    void this.ensureRenderer().then(() => { if (this.model && this.renderer) { if (!this.fitted) this.fit(); this.renderer.setModel(this.model); this.dirty = true; } });
  }

  private async ensureRenderer() {
    if (this.renderer) return;
    if (!this.hasSize()) return; // mounted later by the ResizeObserver
    if (!this.mounting) this.mounting = (async () => {
      const { w, h } = this.size(); const r = new PixiRenderer();
      try { await r.mount(this.mapEl, w, h); this.renderer = r; if (this.model) { this.fit(); r.setModel(this.model); } }
      catch (e) { this.mapEl.setText("Zyx Maps needs WebGL to draw maps, and it is not available here. " + (e as Error).message); }
    })();
    await this.mounting;
  }

  private hasSize() { const b = this.mapEl.getBoundingClientRect(); return b.width >= 2 && b.height >= 2; }
  private size() { const b = this.mapEl.getBoundingClientRect(); return { w: Math.max(50, Math.round(b.width)), h: Math.max(50, Math.round(b.height)) }; }
  fit() {
    if (!this.model) return;
    const { w, h } = this.size(); this.cam.w = w; this.cam.h = h;
    this.cam.fit(0, 0, this.model.width, this.model.height);
    this.renderer?.setFitScale(this.cam.scale);
    this.fitted = true; this.dirty = true;
  }
  onResize() {
    if (!this.renderer || !this.hasSize()) return; const { w, h } = this.size();
    if (w === this.cam.w && h === this.cam.h) return;
    if (!this.userMoved) { this.renderer.resize(w, h); this.fit(); return; }
    const [cx, cy] = this.cam.toWorld(this.cam.w / 2, this.cam.h / 2);
    this.cam.w = w; this.cam.h = h; this.renderer.resize(w, h);
    this.cam.ox = cx - w / 2 / this.cam.scale; this.cam.oy = cy - h / 2 / this.cam.scale; this.dirty = true;
  }
  private loop = () => {
    this.raf = requestAnimationFrame((now) => {
      if (this.zoom.step()) this.dirty = true;
      if (this.dirty && this.renderer && this.mode === "map") { this.dirty = false; if (this.renderer.draw(this.cam, now)) this.dirty = true; }
      this.loop();
    });
  };

  setMode(mode: "map" | "source") {
    this.mode = mode;
    this.mapEl.toggle(mode === "map"); this.sourceEl.toggle(mode === "source");
    if (mode === "source" && !this.editor) {
      this.editor = new EditorView({
        parent: this.sourceEl,
        state: EditorState.create({ doc: this.data, extensions: [lineNumbers(), history(), keymap.of([...defaultKeymap, ...historyKeymap]), EditorView.lineWrapping,
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            this.data = u.state.doc.toString(); this.requestSave();
            window.clearTimeout(this.rebuildTimer); this.rebuildTimer = window.setTimeout(() => this.rebuild(), 300);
          })] }),
      });
    }
    if (mode === "map") { this.onResize(); this.dirty = true; }
  }

  goToLine(line: number) {
    this.setMode("source"); const ed = this.editor!; const l = ed.state.doc.line(Math.min(Math.max(1, line), ed.state.doc.lines));
    ed.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); ed.focus();
  }

  private renderProblems() {
    const el = this.problemsEl; el.empty();
    if (!this.problems.length) { el.toggle(false); return; }
    el.toggle(true);
    const errors = this.problems.filter((p) => p.severity === "error").length;
    const head = el.createDiv("zyx-maps-problems-head");
    setIcon(head.createSpan(), errors ? "alert-circle" : "alert-triangle");
    head.createSpan({ text: ` ${errors} error${errors === 1 ? "" : "s"}, ${this.problems.length - errors} warning${this.problems.length - errors === 1 ? "" : "s"}` });
    const copy = head.createEl("button", { text: "Copy problems" });
    copy.onclick = () => { void navigator.clipboard.writeText(this.problemsText()); new Notice("Problems copied"); };
    const list = el.createDiv("zyx-maps-problems-list");
    for (const p of this.problems) {
      const row = list.createDiv({ cls: `zyx-maps-problem is-${p.severity}` });
      row.createSpan({ cls: "zyx-maps-problem-pos", text: `${p.line}:${p.col}` });
      row.createSpan({ cls: "zyx-maps-problem-code", text: p.code });
      row.createSpan({ text: p.message });
      row.onclick = () => this.goToLine(p.line);
    }
  }
  problemsText() { return formatProblems(this.file?.path ?? "map.zyxm", this.problems); }

  async exportSvg() {
    if (!this.model || !this.file) return;
    const path = this.file.path.replace(/\.zyxm$/, ".svg");
    const svg = renderSvg(this.model, { allRanks: true });
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) await this.app.vault.modify(existing, svg); else await this.app.vault.create(path, svg);
    new Notice(`Exported ${path}`);
  }
}
