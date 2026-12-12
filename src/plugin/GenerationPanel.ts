// The two steps of a map in the map view (ADR 0009, issue #10; sketch in ZyxMapsDocs/design/two-step-panel.md).
// Step 1, Generate: a panel on the right with the generation options, New world, Lock and Start empty; it folds
// into a tab. Step 2, Edit: a small Locked badge at the bottom right, whose Layers list sets `show:`. Every change
// the panel makes is one text edit of the map, so Ctrl+Z undoes it.
import { Modal, setIcon, type App } from "obsidian";
import type { MapModel } from "../engine/model/map.ts";
import { CULTURE_SETS, SHOW_DEFAULT, SHOW_KINDS, WORLD_KEYS, WORLD_TYPES } from "../engine/format/validator.ts";
import { generateCount, setFront, setGenerateCount, setWallGates, setWorldSetting, toRandomWorld, wallGates, worldSettingsOf } from "../engine/format/settings.ts";
import { isRandomWorld } from "../engine/generate/pipeline.ts";

// what a world that draws its own land, or a region, can show: states, provinces, cultures, religions, markers and
// relief come only from a random world's generator
const OWN_LAND_SHOWS = ["towns", "roads", "rivers", "lakes"];

export interface PanelHost {
  app: App;
  mapEl: HTMLElement;
  /** the map's text now */
  text(): string;
  /** replace the map's text with one undoable edit */
  apply(text: string): void;
  /** the model shown, with its generated part */
  model(): MapModel | null;
  /** what each `random` world setting rolled, in the last generation (`world:` lines) */
  rolled(): Record<string, string> | null;
  /** the parent world's name when the map is a region drawn from it (ADR 0011), else null */
  fromParent(): string | null;
  newWorld(): void;
  lock(): Promise<void>;
}

const title = (id: string) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
/** The options under More; the others are grouped in worldOptions */
const MORE = ["size-variety", "growth", "temperature", "rain", "globe"];
const LABEL: Record<string, string> = { type: "World type", "culture-set": "Culture set", cultures: "Cultures", religions: "Religions", states: "States", provinces: "Provinces (%)", towns: "Towns", "size-variety": "Size variety", growth: "Growth", temperature: "Temperatures", rain: "Rain (%)", globe: "Globe" };
const SHOW_LABEL: Record<string, string> = { states: "States", provinces: "Provinces", cultures: "Cultures", religions: "Religions", towns: "Towns", roads: "Roads", rivers: "Rivers", lakes: "Lakes", markers: "Markers", relief: "Relief" };

export class GenerationPanel {
  private el: HTMLElement;
  private folded = false;
  private moreOpen = false;
  private layersOpen = false;

  constructor(private host: PanelHost) {
    this.el = host.mapEl.createDiv({ cls: "zyx-maps-genpanel" });
    // a press on the panel is for the panel, not the map
    for (const ev of ["pointerdown", "wheel", "keydown"]) this.el.addEventListener(ev, (e) => e.stopPropagation());
  }

  /** Draw the panel for the map shown: step 1 (generate), step 2 (badge), or nothing for maps that do not generate */
  update(m: MapModel | null, generates: boolean) {
    this.el.empty();
    if (!m || !generates) { this.el.toggle(false); return; }
    this.el.toggle(true);
    const step2 = !!m.locked || !!m.empty;
    this.el.toggleClass("is-step2", step2); this.el.toggleClass("is-folded", !step2 && this.folded);
    if (step2) this.badge(m); else if (this.folded) this.tab(); else this.panel(m);
  }

  // ---- step 2: a small badge, with the layers it shows
  private badge(m: MapModel) {
    const b = this.el.createDiv({ cls: "zyx-maps-genbadge" });
    setIcon(b.createSpan(), "lock");
    b.createSpan({ text: m.empty ? "Started empty" : "Locked" });
    b.title = m.empty ? "This map was started empty: nothing on it is generated." : "This map is locked: it is never generated again. Everything on it can still be changed by hand.";
    if (m.level === "city") return;
    const l = b.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Layers: what is drawn", title: "Layers: what is drawn" } });
    setIcon(l, "layers");
    l.onclick = () => { this.layersOpen = !this.layersOpen; this.update(this.host.model(), true); };
    if (this.layersOpen) this.showTicks(this.el.createDiv({ cls: "zyx-maps-genlayers" }), m);
  }

  // ---- step 1, folded: a tab at the edge
  private tab() {
    const t = this.el.createDiv({ cls: "zyx-maps-gentab", text: "Generate" });
    t.title = "Show the generation panel";
    t.onclick = () => { this.folded = false; this.update(this.host.model(), true); };
  }

  // ---- step 1: the panel
  private panel(m: MapModel) {
    const head = this.el.createDiv({ cls: "zyx-maps-genhead" });
    const from = this.host.fromParent();
    head.createSpan({ text: m.level === "city" ? "Generate a city" : m.level === "region" ? "Generate a region" : "Generate a world" });
    const fold = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Fold the panel", title: "Fold the panel" } });
    setIcon(fold, "panel-right-close"); fold.onclick = () => { this.folded = true; this.update(this.host.model(), true); };
    const rolled = this.host.rolled();
    const sub = this.el.createDiv({ cls: "zyx-maps-gensub" });
    sub.setText(`Seed ${m.seed}` + (rolled ? ` · ${title(rolled.type ?? "")}, ${rolled.states ?? "?"} states` : ""));

    if (m.level === "city") this.cityOptions();
    else if (from) this.el.createDiv({ cls: "zyx-maps-gennote", text: `This region is ${from} at finer detail: its coast, lakes, rivers, towns, roads and borders come from ${from}, with the same names. New details changes only the small things: the bends of the coast, the forests and the hills.` });
    else if (rolled) this.worldOptions(rolled);
    else if (m.parent || m.level !== "world") this.el.createDiv({ cls: "zyx-maps-gennote", text: "This map is generated inside the land it takes from its parent map." });
    else {
      this.el.createDiv({ cls: "zyx-maps-gennote", text: "This world draws its own land from its lines (landmass, generate landmass), so every seed gives that land, and it has no states, provinces, cultures or religions. A random world picks its land by world type (continents, pangea, archipelago and more), as in Azgaar's generator, with states and all." });
      const rw = this.el.createEl("button", { cls: "zyx-maps-genbtn", text: "Use a random world instead" });
      rw.prepend(iconSpan("globe")); rw.title = "Removes the land lines and the lines that ask the generator to place things, keeping the description. Ctrl+Z brings them back.";
      rw.onclick = () => this.host.apply(toRandomWorld(this.host.text()));
    }

    if (m.level !== "city") { this.el.createDiv({ cls: "zyx-maps-gensec", text: "Show" }); this.showTicks(this.el.createDiv({ cls: "zyx-maps-genticks" }), m); }

    const nw = this.el.createEl("button", { cls: "mod-cta zyx-maps-genbtn", text: m.level === "city" ? "New city" : from ? "New details" : "New world" });
    nw.prepend(iconSpan("dices")); nw.title = from ? `A new seed (Ctrl+Z goes back): new bends of the coast, forests and hills. What comes from ${from} stays.` : "Another one: a new seed (Ctrl+Z goes back). Options you set stay; random ones roll again.";
    nw.onclick = () => this.host.newWorld();
    const lock = this.el.createEl("button", { cls: "zyx-maps-genbtn", text: "Lock and start editing…" });
    lock.prepend(iconSpan("lock")); lock.onclick = () => void this.host.lock();
    const empty = this.el.createDiv({ cls: "zyx-maps-genlink", text: "Start with an empty map instead" });
    empty.title = "Nothing is generated: plain sea, and everything on the map is drawn by you. Ctrl+Z goes back.";
    empty.onclick = () => this.host.apply(setFront(this.host.text(), "generation", "none"));
  }

  private worldOptions(rolled: Record<string, string>) {
    const written = worldSettingsOf(this.host.text());
    const section = (name: string) => this.el.createDiv({ cls: "zyx-maps-gensec", text: name });
    const groups: [string, string[]][] = [["Land", ["type"]], ["Peoples", ["culture-set", "cultures", "religions"]], ["Politics", ["states", "provinces", "towns"]]];
    for (const [name, keys] of groups) { section(name); for (const k of keys) this.option(k, written[k], rolled[k]); }
    const more = this.el.createDiv({ cls: "zyx-maps-genlink is-left", text: (this.moreOpen ? "▾ " : "▸ ") + "More: size variety, growth, climate, globe" });
    more.onclick = () => { this.moreOpen = !this.moreOpen; this.update(this.host.model(), true); };
    if (this.moreOpen) for (const k of MORE) this.option(k, written[k], rolled[k]);
  }

  /** One world setting: a list or a box; empty means random, shown with what it rolled */
  private option(key: string, written: string | undefined, rolled: string | undefined) {
    const row = this.el.createDiv({ cls: "zyx-maps-genrow" });
    row.createEl("label", { text: LABEL[key] ?? title(key) });
    const set = (v: string | null) => this.host.apply(setWorldSetting(this.host.text(), key, v));
    const isSet = written !== undefined && written !== "random";
    const spec = WORLD_KEYS[key];
    if (spec.values) {
      const sel = row.createEl("select", { cls: "dropdown" });
      sel.createEl("option", { value: "", text: `Random${rolled ? ` → ${title(rolled)}` : ""}` });
      for (const v of key === "type" ? WORLD_TYPES : Object.keys(CULTURE_SETS_BY_NAME)) sel.createEl("option", { value: v, text: title(v) });
      sel.value = isSet ? written! : "";
      sel.onchange = () => set(sel.value || null);
    } else {
      const box = row.createEl("input", { type: "text" });
      box.value = isSet ? written! : "";
      box.placeholder = (key === "towns" ? "auto" : "random") + (rolled && rolled !== "auto" ? ` → ${rolled.replace(/"/g, "")}` : "");
      const commit = () => { const v = box.value.trim(); if (v === (isSet ? written : "")) return; set(v ? (spec.triple ? `"${v.replace(/"/g, "")}"` : v) : null); };
      box.addEventListener("change", commit);
      box.addEventListener("keydown", (e) => { if (e.key === "Enter") box.blur(); });
    }
    const reset = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Back to random", title: "Back to random" } });
    setIcon(reset, "rotate-ccw"); reset.toggleClass("is-hidden", !isSet);
    reset.onclick = () => set(null);
  }

  /** A city's options: what the city generator reads */
  private cityOptions() {
    const t = this.host.text();
    this.el.createDiv({ cls: "zyx-maps-gensec", text: "City" });
    const num = (label: string, value: number, apply: (n: number) => string, hint: string) => {
      const row = this.el.createDiv({ cls: "zyx-maps-genrow" });
      row.createEl("label", { text: label }).title = hint;
      const box = row.createEl("input", { type: "number" }); box.value = String(value);
      box.addEventListener("change", () => { const n = Math.round(Number(box.value)); if (Number.isFinite(n) && n >= 0) this.host.apply(apply(n)); });
    };
    num("Districts", generateCount(t, "district") ?? 3, (n) => setGenerateCount(this.host.text(), "district", Math.min(20, n)), "Districts beyond those you named (at most 20)");
    num("Streets", generateCount(t, "road", "street") ?? generateCount(t, "road") ?? 0, (n) => setGenerateCount(this.host.text(), "road", Math.min(400, n), "street"), "Streets inside and around the wall (at most 400)");
    num("Wall gates", wallGates(t) ?? 4, (n) => setWallGates(this.host.text(), Math.max(1, Math.min(8, n))), "Gates in the city wall (1 to 8)");
  }

  /** The Show ticks: the map's `show:` line */
  private showTicks(box: HTMLElement, m: MapModel) {
    const shown = new Set(m.show ?? SHOW_DEFAULT);
    const all = Object.keys(SHOW_KINDS);
    // judged on what the text asks for: the model shown also holds the generated land
    // a locked region of a world (ADR 0011) has its realms in its snapshot, and offers them too
    const realms = m.features.some((f) => f.section === "generated" && (f.type === "state" || f.type === "culture"));
    const random = realms || !!this.host.fromParent() || isRandomWorld({ ...m, features: m.features.filter((f) => f.section !== "generated") });
    const kinds = random ? all : all.filter((k) => OWN_LAND_SHOWS.includes(k));
    for (const k of kinds) {
      const l = box.createEl("label"); const cb = l.createEl("input", { type: "checkbox" }); cb.checked = shown.has(k);
      l.appendText(" " + SHOW_LABEL[k]);
      cb.onchange = () => {
        const next = all.filter((x) => (x === k ? cb.checked : shown.has(x)));
        const same = next.length === SHOW_DEFAULT.length && next.every((x) => SHOW_DEFAULT.includes(x));
        this.host.apply(setFront(this.host.text(), "show", same ? null : next.join(", ")));
      };
    }
  }

  destroy() { this.el.remove(); }
}

// our culture set names, as the validator lists them (CULTURE_SETS there is the list of names)
const CULTURE_SETS_BY_NAME: Record<string, true> = Object.fromEntries(CULTURE_SETS.map((s) => [s, true]));

const iconSpan = (icon: string) => { const s = createSpan(); setIcon(s, icon); return s; };

/** "Lock this world and start editing?": locking is final, so it asks first */
export function confirmLock(app: App, file: string, onLock: () => void, what = "world") {
  const modal = new Modal(app);
  modal.setTitle(`Lock this ${what} and start editing?`);
  modal.contentEl.createEl("p", { text: "It can't be generated again. You can still rename, move, delete and draw anything on it." });
  modal.contentEl.createEl("p", { cls: "zyx-maps-muted", text: `What was generated is saved next to the map as ${file}: keep that file with it. Changed your mind right after? Press Ctrl+Z.` });
  const buttons = modal.contentEl.createDiv({ cls: "modal-button-container" });
  buttons.createEl("button", { text: "Cancel" }).onclick = () => modal.close();
  const ok = buttons.createEl("button", { cls: "mod-cta", text: "Lock and edit" });
  ok.onclick = () => { modal.close(); onLock(); };
  modal.open();
}
