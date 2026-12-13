// The Zyx Maps view for .zyxm files (O1): the map drawn with PixiJS, a source mode for the text,
// and the list of problems. Every change is a change to the text (ADR 0002, 0006).
import { styleNamed } from "../engine/style.ts";
import { Notice, TextFileView, TFile, WorkspaceLeaf, normalizePath, setIcon } from "obsidian";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { check, formatProblems } from "../engine/format/validator.ts";
import type { Problem } from "../engine/format/ast.ts";
import { buildModel, type MapModel } from "../engine/model/map.ts";
import { GENERATOR_VERSION, INTENT_WORDS, generatesAt, readsIntent, templateFor, withGenerated } from "../engine/generate/pipeline.ts";
import { cacheKey, type GenResult } from "../engine/generate/result.ts";
import { lockProblems, lockedPath, setLocked, setWorldLines } from "../engine/lock.ts";
import { GenerationPanel, confirmLock } from "./GenerationPanel.ts";
import type { Generator } from "./generator.ts";
import { MapEditor } from "./MapEditor.ts";
import { generationText } from "../engine/generate/result.ts";
import { renderSvg } from "../engine/export/svg.ts";
import { linkFor, resolveMapLink } from "../engine/project.ts";
import { LEVEL_FOLDER, addSubmapLine, childLevel, inheritedInfo, inheritedUpToDate, isGeneratedWorld, newSubmapText, refreshInherited, slug, townIn, type Area, type InheritedInfo, type SubLevel } from "../engine/submap.ts";
import { isWorldRegion } from "../engine/generate/parent-part.ts";
import { SubmapModal } from "./SubmapModal.ts";
import { NotePicker } from "./NotePicker.ts";
import type { MapService } from "./MapService.ts";
import { ExportModal, renderPng, saveExport, type ExportChoice } from "./exporter.ts";
import { setNote } from "../engine/format/featureEdit.ts";
import type { Feature } from "../engine/model/map.ts";
import { LevelLink, type Neighbour } from "./LevelLink.ts";
import { LevelNav } from "./LevelNav.ts";
import { parse } from "../engine/format/parser.ts";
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
  /** How the last generation was done, for the status line and the bench harness. */
  genInfo: { ms: number; source: "memory" | "disk" | "worker" | "locked" | "none"; key: string; steps?: Record<string, number> } = { ms: 0, source: "none", key: "" };
  private genSeq = 0;
  mapEditor!: MapEditor;
  /** The last generated result, shown (re-merged) while the next one is made, so edits do not flicker. */
  private lastResult: GenResult | null = null;
  private progressEl!: HTMLElement;
  private emptyEl!: HTMLElement;
  /** The two steps (ADR 0009, issue #10): the generation panel in step 1, the Locked badge in step 2 */
  private panel!: GenerationPanel;

  constructor(leaf: WorkspaceLeaf, private service: MapService) { super(leaf); }
  private get generator(): Generator { return this.service.generator; }
  private get memCache(): Map<string, GenResult> { return this.service.memCache; }
  getViewType() { return MAP_VIEW; }
  getIcon() { return "map"; }
  getDisplayText() { return this.file?.basename ?? "Map"; }

  async onOpen() {
    this.contentEl.addClass("zyx-maps-view");
    this.mapEl = this.contentEl.createDiv("zyx-maps-map");
    this.sourceEl = this.contentEl.createDiv("zyx-maps-source");
    this.problemsEl = this.contentEl.createDiv("zyx-maps-problems");
    this.emptyEl = this.mapEl.createDiv({ cls: "zyx-maps-empty", text: "Nothing on this map yet. Open the text with the </> button: describe the map in its intent lines and name what it should have; whatever you do not draw is generated." });
    this.emptyEl.toggle(false);
    this.progressEl = this.mapEl.createDiv({ cls: "zyx-maps-progress" }); this.progressEl.toggle(false);
    // The pane can be hidden or still sizing when the view opens (tabs restored at startup, splits).
    // Watch its real size: mount the renderer once it has one, and keep the canvas in step.
    const ro = new ResizeObserver(() => { if (this.mode === "map") { void this.ensureRenderer().then(() => this.onResize()); } });
    ro.observe(this.mapEl); this.register(() => ro.disconnect());
    this.addAction("download", "Export as SVG or PNG", () => this.exportMap());
    this.addAction("code-2", "Show the text (source mode)", () => this.setMode(this.mode === "map" ? "source" : "map"));
    this.addAction("dices", "Try another map: a new seed (Ctrl+Z goes back)", () => this.newSeed());
    this.zoom = new ZoomInput(this.cam, () => (this.dirty = true));
    this.registerDomEvent(this.mapEl, "wheel", (e: WheelEvent) => { this.userMoved = true; this.zoom.wheel(e, this.mapEl.getBoundingClientRect()); this.mapEditor?.zoomed(); }, { passive: false });
    // select, move, rename, delete, undo; dragging on empty map pans (M3)
    const view = this; // eslint-disable-line @typescript-eslint/no-this-alias -- the editor's host object below has methods of its own, so `this` there is not the view
    this.mapEditor = new MapEditor({
      get mapEl() { return view.mapEl; }, get cam() { return view.cam; }, get renderer() { return view.renderer; },
      model: () => view.model, text: () => view.data, customStamps: () => view.customStamps(), createSubmap: (area) => view.createSubmap(area),
      openNote: (link, newTab) => { void view.app.workspace.openLinkText(link, view.file?.path ?? "", newTab ? "tab" : "split"); },
      hoverNote: (e, link) => view.app.workspace.trigger("hover-link", { event: e, source: "zyx-maps", hoverParent: view, targetEl: view.mapEl, linktext: link, sourcePath: view.file?.path ?? "" }),
      noteExists: (link) => !!view.app.metadataCache.getFirstLinkpathDest(link, view.file?.path ?? ""),
      pickNote: (f) => view.pickNote(f),
      setText: (next) => { view.setViewData(next, false); view.requestSave(); },
      redraw: () => { view.dirty = true; }, goToLine: (l) => view.goToLine(l), panned: () => { view.userMoved = true; },
    }, (el, type, fn, opts) => this.registerDomEvent(el as HTMLElement, type as "click", fn as (e: MouseEvent) => void, opts));
    this.panel = new GenerationPanel({
      app: this.app, mapEl: this.mapEl, text: () => view.data, apply: (text) => view.mapEditor.apply({ text }),
      model: () => view.model, rolled: () => view.lastResult?.world ?? null, fromParent: () => view.fromParent,
      newWorld: () => view.newSeed(), lock: () => view.lock(),
    });
    this.register(() => this.panel.destroy());
    this.levels = new LevelLink({
      get mapEl() { return view.mapEl; }, get cam() { return view.cam; }, get renderer() { return view.renderer; }, get model() { return view.model; }, get path() { return view.file?.path ?? null; },
      resolve: (link) => { const here = view.file?.path; if (!here) return null; return resolveMapLink(link, here, view.app.vault.getFiles().map((f) => f.path)).path ?? null; },
      load: (p) => view.loadModel(p), size: () => view.size(), redraw: () => { view.dirty = true; },
      switchTo: (p, r, m, c, n) => view.switchLevel(p, r, m, c, n),
    });
    this.nav = new LevelNav({
      get mapEl() { return view.mapEl; }, get cam() { return view.cam; }, get model() { return view.model; }, get path() { return view.file?.path ?? null; },
      resolve: (link, from) => { const here = from ?? view.file?.path; if (!here) return null; return resolveMapLink(link, here, view.app.vault.getFiles().map((f) => f.path)).path ?? null; },
      head: async (p) => { const f = view.app.vault.getAbstractFileByPath(p); if (!(f instanceof TFile)) return null; const m = buildModel(parse(await view.app.vault.cachedRead(f)).doc); return { name: m.name, parent: m.parent }; },
      open: (p) => { const f = view.app.vault.getAbstractFileByPath(p); if (f instanceof TFile) void view.leaf.openFile(f); },
      redraw: () => { view.dirty = true; }, isActive: () => view.app.workspace.getActiveViewOfType(MapView) === view,
    }, (el, type, fn) => this.registerDomEvent(el as HTMLElement, type as "click", fn as (e: MouseEvent) => void));
    // double-click: finishes a line in a drawing tool, else fits the map
    this.registerDomEvent(this.mapEl, "dblclick", () => { if (this.mapEditor.tool !== "select") { this.mapEditor.finishDraft(); return; } this.userMoved = false; this.fit(); });
    // A3: reload when the file changes outside this view (another editor, an AI agent, git)
    this.registerEvent(this.app.vault.on("modify", async (f) => {
      if (f.path.startsWith(this.stampsDir()) && f.path.endsWith(".svg")) { this.renderer?.clearStamps(); this.dirty = true; return; } // a custom stamp was redrawn
      if (this.parentPath && f.path === this.parentPath) { void this.checkInherited(true); return; } // the parent changed: still in step?
      if (f !== this.file || !(f instanceof TFile)) return;
      const text = await this.app.vault.read(f);
      if (text !== this.data) this.setViewData(text, false);
    }));
    this.setMode("map");
    this.loop();
  }

  async onClose() { this.levels?.dispose(); window.cancelAnimationFrame(this.raf); window.clearTimeout(this.rebuildTimer); this.editor?.destroy(); this.renderer?.destroy(); this.renderer = null; }

  getViewData() { return this.data; }
  setViewData(data: string, clear: boolean) {
    this.data = data;
    if (clear) { // another file
      const sw = this.pendingSwitch && this.pendingSwitch.path === this.file?.path ? this.pendingSwitch : null; this.pendingSwitch = null;
      this.fitted = false; this.userMoved = false; this.lastResult = null; this.mapEditor?.reset();
      if (sw) { // drill-down: the neighbour's renderer and camera take over, the old map becomes the neighbour
        this.renderer = sw.renderer; this.cam.scale = sw.cam.scale; this.cam.ox = sw.cam.ox; this.cam.oy = sw.cam.oy;
        this.cam.minScale = sw.cam.minScale; this.cam.maxScale = sw.cam.maxScale;
        this.fitted = true; this.userMoved = true; this.adopted = { text: data, model: sw.model };
        this.levels.adopt(sw.neighbour, sw.path); this.dirty = true;
      } else { this.levels?.dispose(); this.adopted = null; this.cam.minScale = 0.05; this.cam.maxScale = 4096; }
    }
    if (this.editor && this.editor.state.doc.toString() !== data) this.editor.dispatch({ changes: { from: 0, to: this.editor.state.doc.length, insert: data } });
    this.rebuild();
    if (clear) { this.nav?.show(false); void this.nav?.updateCrumbs(); this.stale = null; void this.checkInherited(); }
  }
  clear() { this.data = ""; this.model = null; }

  /** Parse, validate and build the model. A file with errors keeps showing what can still be drawn. */
  rebuild() {
    const paths = this.app.vault.getFiles().map((f) => f.path);
    const here = this.file?.path ?? "";
    const r = check(this.data, { resolveMap: (t) => resolveMapLink(t, here, paths).result });
    this.problems = this.withStale(r.problems);
    this.model = buildModel(r.doc);
    // the project's default style (ADR 0007) when the map has none of its own; read once, then rebuilt
    const path = this.file?.path;
    if (path && !this.model.style) { const ps = this.service.projectStyle(path); if (ps === null) void this.service.loadProjectStyle(path).then(() => { if (this.file?.path === path) this.rebuild(); }); else this.model.style = ps; }
    this.mapEl.setCssProps({ "--zyx-maps-sea": styleNamed(this.model.style).sea });
    // Generated content arrives later (worker or cache). Meanwhile the last result is shown with the new text's
    // own features and overrides, so an edit does not make the generated part disappear.
    const authored = this.model;
    this.noteIntent(authored);
    const adopted = this.adopted?.text === this.data ? this.adopted : null;
    if (adopted) this.model = adopted.model; // after a switch: what is on screen already
    if (generatesAt(authored.level) && !authored.empty) { // generation: none, a map started empty, is never generated
      if (this.lastResult && !adopted) this.model = withGenerated(authored, this.lastResult);
      void this.generateFor(authored, this.problems.slice());
    } else { this.genSeq++; this.adopted = null; }
    this.mapEditor?.refresh();
    this.updateStep();
    this.renderProblems();
    this.emptyEl.toggle(!this.model.features.some((f) => f.kind !== "none"));
    if (adopted) return; // the renderer already shows this map
    void this.ensureRenderer().then(() => { if (this.model && this.renderer) { if (!this.fitted) this.fit(); this.renderer.setModel(this.model); this.dirty = true; } });
  }

  /** What the intent looked like at the last rebuild, and at the start of a run of edits to it. */
  private intentSeen: { path: string; intent: string; template: string } | null = null;
  private intentBase: string | null = null; private intentTimer = 0;
  /**
   * The generator reads only a few words of the intent (ADR 0005): when the intent was changed and the map
   * cannot follow, say so once the typing stops, and how to change the map instead.
   */
  private noteIntent(m: MapModel) {
    const path = this.file?.path ?? ""; const intent = m.intent.join("\n");
    const template = readsIntent(m) ? templateFor(m, m.features.some((f) => f.type === "landmass" && f.kind === "none")) : "";
    const prev = this.intentSeen; this.intentSeen = { path, intent, template };
    if (!prev || prev.path !== path) { window.clearTimeout(this.intentTimer); this.intentBase = null; return; }
    if (prev.intent === intent) return;
    if (this.intentBase === null) this.intentBase = prev.template;
    window.clearTimeout(this.intentTimer);
    this.intentTimer = window.setTimeout(() => {
      const base = this.intentBase; this.intentBase = null;
      if (this.intentSeen?.path !== path || this.intentSeen.template !== base) return; // the map follows the new intent
      const reads = readsIntent(m) ? `reads only a few words in it (${INTENT_WORDS}), so the map stays the same` : "does not read the intent on this map";
      new Notice(`The intent is saved, but the generator ${reads}. To change the map, change the lines under the intent, or run "Copy map for an AI assistant" and ask an AI to do it.`, 15000);
    }, 2500);
  }

  /** The map's text with a request to make its lines match its intent, for pasting into an AI chat (chapter 4). */
  aiRequestText(): string {
    return [
      "This is a map from Zyx Maps, an Obsidian plugin for fantasy maps. Its .zyxm format is described here; read it first:",
      "https://github.com/kapilsharma/ZyxMaps/blob/main/ZyxMapsDocs/zyxm-for-ai.md",
      "",
      "The generator reads only a few words of the intent sentences. Change the other lines of the map so that the generated map matches the intent: add, remove or change landmasses, regions, sizes, counts and named places. Keep the intent, the frontmatter (seed included), the names and the overrides as they are, unless the intent asks otherwise. Answer with the whole file.",
      "",
      "```",
      this.data.trimEnd(),
      "```",
      "",
    ].join("\n");
  }

  /** Generated content for the current text: from memory, the disk cache, or the worker (ADR 0002, 0005). */
  private async generateFor(authored: MapModel, baseProblems: Problem[]) {
    const seq = ++this.genSeq; const t0 = performance.now();
    const text = this.data;
    // a region of a generated world is drawn from its parent (ADR 0011): what it takes from it joins the key
    const part = this.file ? await this.service.parentPartFor(this.file.path, authored) : null;
    if (seq !== this.genSeq) return;
    this.fromParent = part && part !== "missing" ? part.name : null; this.panel?.update(authored, generatesAt(authored.level));
    if (part === "missing") {
      this.showProgress(null);
      this.problems = [...baseProblems, { line: 1, col: 1, severity: "warning", code: "ZYXM041", message: `This region is drawn from its parent map (${authored.parent}), which can't be found. Put the parent back, or fix the parent: line.` }];
      this.renderProblems(); return;
    }
    if (part) authored.parentPart = part;
    const key = this.service.genKey(text, part);
    this.genKeyNow = { text, key };
    let source: MapView["genInfo"]["source"] = "memory";
    let res: GenResult | null = null;
    if (authored.locked && this.file) { // ADR 0008: the snapshot, never the generator
      const path = this.file.path; const snap = await this.service.readSnapshot(path);
      if (seq !== this.genSeq) return;
      baseProblems = [...baseProblems, ...lockProblems(authored, snap, lockedPath(path.slice(path.lastIndexOf("/") + 1)))].sort((a, b) => a.line - b.line);
      if (snap) { res = snap; source = "locked"; }
    }
    if (!res) res = this.memCache.get(key) ?? null;
    if (!res) { res = await this.readCache(key); source = "disk"; }
    if (!res) {
      source = "worker";
      this.showProgress("Generating…");
      try { res = await this.generator.generate(authored, (step, done, total) => { if (seq === this.genSeq) this.showProgress(`Generating · ${step} (${done}/${total})`); }); }
      catch (e) {
        if (seq !== this.genSeq) return;
        this.showProgress(null); console.error("Zyx Maps: generation failed", e);
        this.problems = [...baseProblems, { line: 1, col: 1, severity: "warning", code: "ZYXM900", message: `Generation failed: ${(e as Error).message}` }];
        this.renderProblems(); return;
      }
      const tw = performance.now(); void this.writeCache(key, res); this.lastWriteMs = performance.now() - tw;
    }
    if (source !== "locked") this.memCache.set(key, res);
    if (this.memCache.size > 8) this.memCache.delete(this.memCache.keys().next().value!);
    if (seq !== this.genSeq) return; // the text changed meanwhile
    this.showProgress(null);
    this.genMs = performance.now() - t0; this.genInfo = { ms: this.genMs, source, key };
    const tm = performance.now();
    this.lastResult = res;
    const merged = withGenerated(authored, res);
    const mergeMs = performance.now() - tm;
    this.model = merged;
    this.problems = this.withStale([...baseProblems, ...(merged.orphanOverrides ?? []).map((o) => ({ line: o.pos.line, col: o.pos.col, severity: "warning" as const, code: "ZYXM033",
      message: `\`${o.form} ${o.name}\` no longer matches a generated feature (none of that type near its at=). The override is kept; point it at another feature or delete it.` }))]);
    this.renderProblems();
    this.emptyEl.toggle(!merged.features.some((f) => f.kind !== "none"));
    const ts = performance.now();
    const same = this.adopted?.text === this.data && source === "memory"; this.adopted = null; // after a switch, the same result: already drawn
    if (this.renderer && !same) { if (!this.fitted) this.fit(); this.renderer.setModel(merged); this.dirty = true; }
    this.mapEditor?.refresh();
    this.updateStep();
    this.genInfo.steps = { mergeMs, setModelMs: performance.now() - ts, cacheWriteSyncMs: this.lastWriteMs, ...this.renderer?.lastTimings };
  }
  private lastWriteMs = 0;
  /** The cache key of the last generation asked for, with the text it was for (Lock and Regenerate use it). */
  private genKeyNow: { text: string; key: string } | null = null;
  /** The parent world's name when this map is a region drawn from it (ADR 0011), for the panel. */
  fromParent: string | null = null;

  private showProgress(text: string | null) { this.progressEl.toggle(!!text); if (text) this.progressEl.setText(text); }

  /** The project folder of this map ("" for the vault root). */
  private projectDir(path = this.file?.path): string { return path ? this.service.projectDir(path) : ""; }
  /**
   * A sub-map of an area of this map (M4, Z2): asks for its name and level, writes the child file into
   * the project (`cities/`, `regions/`, `districts/`) with the outlines it inherits, and adds the
   * `submap(...)` line to this map as one undoable edit.
   */
  createSubmap(area: Area) {
    const m = this.model; const file = this.file; if (!m || !file) return;
    // a sub-map is made from a finished map (ADR 0009): in step 1 the map can still change
    if (generatesAt(m.level) && !m.locked && !m.empty) { new Notice("Lock this map first: a sub-map is made from its part of a locked map."); return; }
    const level = childLevel(m.level, area[2], m.width);
    const town = isGeneratedWorld(m) ? townIn(m, area) : null; // a city of a generated world is named after its town
    new SubmapModal(this.app, level, (r) => { if (r) void this.writeSubmap(m, file.path, area.map((v) => Math.round(v * 10) / 10) as Area, r.name, r.level); }, level === "city" && town?.label ? town.label : undefined, isGeneratedWorld(m)).open();
  }
  private async writeSubmap(m: MapModel, parentPath: string, area: Area, name: string, level: SubLevel) {
    const dir = this.projectDir(); const folder = (dir ? dir + "/" : "") + LEVEL_FOLDER[level];
    const paths = this.app.vault.getFiles().map((f) => f.path);
    const base = slug(name); let path = `${folder}/${base}.zyxm`;
    for (let n = 2; paths.includes(path); n++) path = `${folder}/${base}-${n}.zyxm`;
    const all = [...paths, path];
    const childLink = linkFor(parentPath, path, all), parentLink = linkFor(path, parentPath, all);
    // the parent as saved and generated, the same way a child later checks it is in step (not a model that may still
    // show the previous generation while a new one runs)
    await this.save(); const shown = (await this.loadModel(parentPath)) ?? m;
    // a region of a generated world is drawn from it (ADR 0011): judged on this map's own text
    const fromWorld = level === "region" && isWorldRegion({ level, area, parent: parentLink }, buildModel(parse(this.data).doc));
    const text = newSubmapText(shown, area, { name, level, parentLink, childLink, seed: Math.floor(Math.random() * 1_000_000), fromWorld });
    try {
      if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
      await this.app.vault.create(path, text);
    } catch (e) { new Notice(`Could not create ${path}: ${(e as Error).message}`); return; }
    this.mapEditor.apply({ text: addSubmapLine(this.data, childLink, area, level) });
    new Notice(`Created ${path}.`);
    this.lastCreatedSubmap = path;
  }
  /** The path of the last sub-map made in this view (for the bench check). */
  lastCreatedSubmap: string | null = null;

  /** Drill-down between levels (M4): the neighbour map drawn with this one. */
  levels!: LevelLink;
  /** Breadcrumb, sub-map outlines, going up (M4). */
  nav!: LevelNav;
  /** A switch to another level in progress: the file being opened, and what it takes over. */
  private pendingSwitch: { path: string; renderer: PixiRenderer; model: MapModel; cam: Camera; neighbour: Neighbour } | null = null;
  /** After a switch, the text and model the renderer already shows: they are not built again. */
  private adopted: { text: string; model: MapModel } | null = null;
  /** Switches between levels, for the bench harness: when, from where to where. */
  switches: { at: number; from: string; to: string }[] = [];

  /** The map at a path as it is shown: its features with its generated content (from the caches or the worker). */
  private loadModel(path: string): Promise<MapModel | null> { return this.service.displayModel(path); }

  // ---- keeping a child in step with its parent (M4, ADR 0001)

  /** ZYXM036 when this map's inherited outlines no longer match its parent; kept across rebuilds. */
  private stale: Problem | null = null;
  private parentPath: string | null = null;
  private withStale(ps: Problem[]): Problem[] { const rest = ps.filter((p) => p.code !== "ZYXM036"); return this.stale ? [...rest, this.stale] : rest; }
  private parentOf(): { path: string; info: InheritedInfo } | null {
    const info = inheritedInfo(this.data); const here = this.file?.path; if (!info || !here) return null;
    const p = resolveMapLink(info.from, here, this.app.vault.getFiles().map((f) => f.path)).path; return p ? { path: p, info } : null;
  }
  /** Compare the inherited outlines with the parent as it is now. */
  async checkInherited(parentChanged = false) {
    const text = this.data; const po = this.parentOf(); this.parentPath = po?.path ?? null;
    // a region of a generated world copies nothing (ADR 0011): in step 1 it is drawn from the parent as it is now
    const worldRegion = po?.info.missing && this.model?.level === "region" && this.file ? (await this.service.parentPartFor(this.file.path, buildModel(parse(text).doc))) !== null : false;
    if (worldRegion && parentChanged && !this.model?.locked) this.rebuild(); // drawn again from the parent as it is now
    if (!po || !this.model || worldRegion) { if (this.stale) { this.stale = null; this.problems = this.withStale(this.problems); this.renderProblems(); } return; }
    const parent = await this.loadModel(po.path); if (!parent || text !== this.data || !this.model) return;
    const ok = inheritedUpToDate(text, parent, this.model.width);
    this.stale = ok === false ? { line: po.info.line, col: 1, severity: "warning", code: "ZYXM036",
      message: po.info.missing ? `This map has no outlines from ${parent.name} yet (its coasts, water and rivers in this area). Refresh to copy them in; your own features are not touched.` : `The outlines inherited from ${parent.name} are out of date: ${parent.name} has changed in this area${po.info.hash ? "" : " (or they were never stamped with parent-hash)"}. Refresh them; your own features are not touched.` } : null;
    this.problems = this.withStale(this.problems); this.renderProblems();
  }
  /** Replace the inherited outlines with the parent's as they are now (one undoable edit). */
  async refreshInherited() {
    const po = this.parentOf(); if (!po || !this.model) { new Notice("This map has no parent to refresh from."); return; }
    const parent = await this.loadModel(po.path); if (!parent) { new Notice(`Could not read ${po.path}.`); return; }
    const r = refreshInherited(this.data, parent, this.model.width); if (!r) return;
    if (!r.changed) { new Notice("The inherited outlines are already up to date."); this.stale = null; this.problems = this.withStale(this.problems); this.renderProblems(); return; }
    this.stale = null; this.mapEditor.apply({ text: r.text }); new Notice(`Outlines refreshed from ${parent.name}.`);
  }

  /** Open another level in this view, keeping what is on screen (LevelLink calls this). */
  private switchLevel(path: string, renderer: PixiRenderer, model: MapModel, cam: Camera, neighbour: Neighbour) {
    const f = this.app.vault.getAbstractFileByPath(path); if (!(f instanceof TFile)) return;
    this.pendingSwitch = { path, renderer, model, cam, neighbour };
    this.switches.push({ at: performance.now(), from: this.file?.path ?? "", to: path });
    this.leaf.openFile(f).catch((e) => { console.error("Zyx Maps: could not open the other level", e); this.lastSwitchError = String((e as Error)?.stack ?? e); });
  }
  lastSwitchError: string | null = null;

  /** Link a feature to a note chosen in the vault, or to a new note made for it (M5, O3). */
  pickNote(f: Feature) {
    const here = this.file?.path ?? "";
    new NotePicker(this.app, (c) => void (async () => {
      let file: TFile;
      if ("file" in c) file = c.file;
      else {
        const parent = this.app.fileManager.getNewFileParent(here); const name = c.create.replace(/[\\/:*?"<>|#^[\]]/g, " ").trim() || "Untitled"; // characters a note name cannot have
        const path = normalizePath(`${parent.path === "/" ? "" : parent.path + "/"}${name}.md`);
        const existing = this.app.vault.getAbstractFileByPath(path);
        file = existing instanceof TFile ? existing : await this.app.vault.create(path, "");
      }
      const fresh = this.model?.features.find((x) => x.id === f.id) ?? f;
      this.mapEditor.apply(setNote(this.data, fresh, this.app.metadataCache.fileToLinktext(file, here, true)));
    })()).open();
  }

  /** `<project>/stamps/`: custom stamp sets, one folder of SVG files per set (D8). */
  private stampsDir() { const d = this.projectDir(); return (d ? d + "/" : "") + "stamps/"; }
  /** Custom stamps in this map's project: `stamps/<set>/<symbol>.svg`. */
  customStamps(): { set: string; symbol: string }[] {
    const dir = this.stampsDir(); const out: { set: string; symbol: string }[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "svg" || !f.path.startsWith(dir)) continue;
      const rest = f.path.slice(dir.length).split("/"); if (rest.length === 2) out.push({ set: rest[0], symbol: f.basename });
    }
    return out.sort((a, b) => (a.set + a.symbol).localeCompare(b.set + b.symbol));
  }
  private async stampSvg(set: string, symbol: string): Promise<string | null> {
    const f = this.app.vault.getAbstractFileByPath(`${this.stampsDir()}${set}/${symbol}.svg`);
    return f instanceof TFile ? this.app.vault.cachedRead(f) : null;
  }

  private cachePath(key: string, path = this.file?.path) { return path ? this.service.cachePath(key, path) : null; }
  private readCache(key: string, path = this.file?.path): Promise<GenResult | null> { return path ? this.service.readCache(key, path) : Promise.resolve(null); }
  private writeCache(key: string, res: GenResult, path = this.file?.path) { return path ? this.service.writeCache(key, res, path) : Promise.resolve(); }

  /** Step 1 or step 2 (ADR 0009): a map that generates and is neither locked nor started empty is in step 1, where
   * nothing is edited: the edit toolbar is hidden and the generation panel shown. */
  private updateStep() {
    const authored = this.model; if (!authored || !this.mapEditor) return;
    const generates = generatesAt(authored.level);
    this.mapEditor.setViewOnly(generates && !authored.locked && !authored.empty);
    this.panel?.update(authored, generates);
    this.emptyEl.setText(authored.empty ? "This map was started empty: draw it with the tools on the left, or describe it in the text with the </> button." : "Nothing on this map yet. Open the text with the </> button: describe the map in its intent lines and name what it should have; whatever you do not draw is generated.");
  }

  /** Lock, asked first (ADR 0009): locking is final. */
  async lock() {
    const file = this.file; if (!file || !this.model) return;
    if (this.model.locked) { new Notice("This map is already locked."); return; }
    confirmLock(this.app, lockedPath(file.name), () => void this.lockNow(), this.model.level);
  }

  /** Lock the map (ADR 0008, 0009): save what is generated now next to it, then add `generation: locked`. There is no unlock. */
  async lockNow() {
    const file = this.file; if (!file || !this.model) return;
    const authored = buildModel(parse(this.data).doc);
    if (!generatesAt(authored.level) || authored.empty) { new Notice("Only maps that are generated (world, region and city maps) can be locked; this one was started empty."); return; }
    if (authored.locked) { new Notice("This map is already locked."); return; }
    const key = this.genKeyNow?.text === this.data ? this.genKeyNow.key : null;
    const res = key ? this.memCache.get(key) ?? (await this.readCache(key)) : null;
    if (!res) { new Notice("The map is still being generated. Lock it when it is done."); return; }
    await this.service.writeSnapshot(file.path, res, authored);
    // the world: section says what each random setting rolled (ADR 0010); Ctrl+Z undoes the lock as one edit
    const locked = setLocked(this.data, true);
    this.mapEditor.apply({ text: res.world ? setWorldLines(locked, res.world) : locked });
    new Notice(`Locked. The generated map is saved in ${lockedPath(file.name)}, next to the map: keep that file with it. Text changes and plugin updates no longer change what was generated.`, 12000);
  }
  isLocked() { return /^generation:\s*locked\s*$/m.test(this.data.split(/^---\s*$/m)[1] ?? ""); }

  /** Forget the cached result and generate again. */
  async regenerate() {
    if (this.model?.locked && this.file) { this.service.forgetSnapshot(this.file.path); this.rebuild(); new Notice("This map is locked: it shows its saved snapshot and is never generated again. For another world, make a new map."); return; }
    const key = this.genKeyNow?.text === this.data ? this.genKeyNow.key : cacheKey(generationText(this.data), GENERATOR_VERSION); this.memCache.delete(key);
    const p = this.cachePath(key); if (p && (await this.app.vault.adapter.exists(p.file))) await this.app.vault.adapter.remove(p.file);
    this.rebuild();
  }

  /** A new random seed in the frontmatter: one line of the file changes, and the map is generated again. */
  newSeed() {
    if (this.isLocked()) { new Notice("This map is locked, so it keeps its world. For another world, make a new map."); return; }
    const seed = Math.floor(Math.random() * 1_000_000);
    if (!/^seed:\s*\S+/m.test(this.data)) { new Notice("This map has no seed line in its frontmatter."); return; }
    const text = this.data.replace(/^seed:\s*\S+/m, `seed: ${seed}`);
    this.mapEditor.apply({ text }); new Notice(`New seed: ${seed} (Ctrl+Z goes back)`); // one undoable edit
  }

  private async ensureRenderer() {
    if (this.renderer) return;
    if (!this.hasSize()) return; // mounted later by the ResizeObserver
    if (!this.mounting) this.mounting = (async () => {
      const { w, h } = this.size(); const r = new PixiRenderer();
      r.stampSource = (set, symbol) => this.stampSvg(set, symbol); r.onAsset = () => { this.dirty = true; };
      try { await r.mount(this.mapEl, w, h); }
      catch (e) { this.mapEl.setText("Zyx Maps needs WebGL to draw maps, and it is not available here. " + (e as Error).message); return; }
      this.renderer = r; // a drawing error from here on is a bug, not missing WebGL: it must not wipe the map element
      if (this.model) { this.fit(); r.setModel(this.model); }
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
    const a = this.pendingArea; this.pendingArea = null;
    if (a) { this.cam.fit(a[0], a[1], a[0] + a[2], a[1] + a[3]); this.userMoved = true; } // opened from an embed: its area
  }
  /** An area to show once the map is drawn (opening it from an embed, M5). */
  private pendingArea: Area | null = null;
  showArea(area: Area) {
    if (this.model && this.renderer && this.fitted) { const { w, h } = this.size(); this.cam.w = w; this.cam.h = h; this.cam.fit(area[0], area[1], area[0] + area[2], area[1] + area[3]); this.userMoved = true; this.dirty = true; }
    else this.pendingArea = area;
  }
  onResize() {
    if (!this.renderer || !this.hasSize()) return; const { w, h } = this.size();
    if (w === this.cam.w && h === this.cam.h) return;
    this.levels.resize(w, h);
    if (!this.userMoved) { this.renderer.resize(w, h); this.fit(); return; }
    const [cx, cy] = this.cam.toWorld(this.cam.w / 2, this.cam.h / 2);
    this.cam.w = w; this.cam.h = h; this.renderer.resize(w, h);
    this.cam.ox = cx - w / 2 / this.cam.scale; this.cam.oy = cy - h / 2 / this.cam.scale; this.dirty = true;
  }
  private loop = () => {
    this.raf = window.requestAnimationFrame((now) => {
      if (this.zoom.step()) { this.dirty = true; this.mapEditor?.zoomed(); }
      if (this.nav.step(now)) { this.dirty = true; this.userMoved = true; }
      if (this.dirty && this.renderer && this.mode === "map") { this.dirty = false; if (this.renderer.draw(this.cam, now)) this.dirty = true; this.levels.frame(now); this.nav.place(); }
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
      const type = p.code === "ZYXM033" ? /generated\.([\w-]+)\./.exec(this.data.split("\n")[p.line - 1] ?? "")?.[1] : undefined;
      if (p.code === "ZYXM036") { const b = row.createEl("button", { text: "Refresh" }); b.onclick = (e) => { e.stopPropagation(); void this.refreshInherited(); }; }
      if (type) { // an orphaned override: re-attach it to a feature, or remove it (ADR 0006)
        const re = row.createEl("button", { text: "Re-attach" }); re.onclick = (e) => { e.stopPropagation(); if (this.mode !== "map") this.setMode("map"); this.mapEditor.startReattach(p.line, type); };
        const rm = row.createEl("button", { text: "Remove" }); rm.onclick = (e) => { e.stopPropagation(); this.mapEditor.removeOverride(p.line); };
      }
    }
  }
  problemsText() { return formatProblems(this.file?.path ?? "map.zyxm", this.problems); }

  /** Export (E1, E2): the dialog, then the file next to the map. */
  exportMap() {
    if (!this.model || !this.file) return;
    new ExportModal(this.app, this.fitted && this.userMoved, (c) => { this.exportWith(c).catch((e) => { console.error("Zyx Maps: export failed", e); this.lastExportError = String((e as Error)?.stack ?? e); new Notice(`Export failed: ${(e as Error).message}`); }); }, styleNamed(this.model?.style).name).open();
  }
  lastExportError: string | null = null;
  /** The whole map as SVG, every name (the M1 export; also the header's quick action). */
  async exportSvg() { await this.exportWith({ format: "svg", area: "map", width: 1600, density: 1, allNames: true }); }

  /** The area in view, inside the map. */
  private viewArea(): Area | null {
    const m = this.model; if (!m) return null; const [x0, y0, x1, y1] = this.cam.view();
    const ax = Math.max(0, x0), ay = Math.max(0, y0), bx = Math.min(m.width, x1), by = Math.min(m.height, y1);
    return bx > ax && by > ay ? [ax, ay, bx - ax, by - ay] : null;
  }

  async exportWith(c: ExportChoice): Promise<string | null> {
    const shown = this.model, file = this.file; if (!shown || !file) return null;
    const m = c.style ? { ...shown, style: c.style } : shown;
    const area: Area = c.area === "view" ? this.viewArea() ?? [0, 0, m.width, m.height] : [0, 0, m.width, m.height];
    const suffix = c.area === "view" ? "-area" : "";
    if (c.format === "svg") {
      const stamps: Record<string, string> = {}; // custom stamps used on this map, embedded in the export
      for (const f of m.features) if (f.type === "stamp" && f.attrs.set) { const k = f.attrs.set + "/" + (f.attrs.symbol ?? ""); if (!(k in stamps)) { const t = await this.stampSvg(f.attrs.set, f.attrs.symbol ?? ""); if (t) stamps[k] = t; } }
      const pxWidth = c.area === "view" ? Math.round(this.cam.w * (area[2] / (this.cam.w / this.cam.scale))) : 1600;
      return saveExport(this.app, file.path, suffix, "svg", renderSvg(m, { allRanks: c.allNames, stamps, ...(c.area === "view" ? { area } : {}), pxWidth }));
    }
    const notice = new Notice("Drawing the PNG…", 0);
    try {
      const blob = await renderPng(m, area, { width: c.width, density: c.density, stampSource: (set, sym) => this.stampSvg(set, sym) });
      return await saveExport(this.app, file.path, suffix, "png", await blob.arrayBuffer());
    } catch (e) { new Notice(`The PNG could not be made: ${(e as Error).message}`); return null; }
    finally { notice.hide(); }
  }

}
