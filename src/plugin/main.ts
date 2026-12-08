import { App, Modal, Notice, Plugin, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { MapView, MAP_VIEW } from "./MapView.ts";
import { ProjectView, PROJECT_VIEW } from "./ProjectView.ts";
import { newProjectFile, projectOf } from "../engine/project.ts";
import { Generator } from "./generator.ts";
import { LinkIndex } from "./LinkIndex.ts";
import { MapService } from "./MapService.ts";
import { MapEmbed } from "./MapEmbed.ts";
import { JourneyView, JOURNEY_VIEW } from "./JourneyView.ts";
import { lockedPath } from "../engine/lock.ts";

export default class ZyxMapsPlugin extends Plugin {
  generator!: Generator;
  /** Maps in Obsidian's link index (M5). */
  links!: LinkIndex;
  /** Maps as shown (generated content included), for views, exports and embeds. */
  maps!: MapService;

  async onload() {
    this.generator = new Generator();
    this.register(() => this.generator.destroy());
    this.maps = new MapService(this.app, this.generator);
    this.registerView(MAP_VIEW, (leaf) => new MapView(leaf, this.maps));
    this.registerView(PROJECT_VIEW, (leaf) => new ProjectView(leaf));
    this.registerView(JOURNEY_VIEW, (leaf) => new JourneyView(leaf, this));
    this.registerExtensions(["zyxm"], MAP_VIEW);
    this.registerExtensions(["zyxmaps"], PROJECT_VIEW);
    // a project's default style changed: open maps without a style of their own follow it
    this.registerEvent(this.app.vault.on("modify", (f) => {
      if (!f.path.endsWith(".zyxmaps")) return;
      this.maps.forgetProjectStyles();
      for (const leaf of this.app.workspace.getLeavesOfType(MAP_VIEW)) if (leaf.view instanceof MapView) leaf.view.rebuild();
    }));
    // a locked map's snapshot follows the map when it is renamed or moved (ADR 0008)
    this.registerEvent(this.app.vault.on("rename", (f, oldPath) => {
      if (!(f instanceof TFile) || f.extension !== "zyxm") return;
      const old = this.app.vault.getAbstractFileByPath(lockedPath(oldPath));
      if (old instanceof TFile && !this.app.vault.getAbstractFileByPath(lockedPath(f.path))) void this.app.fileManager.renameFile(old, lockedPath(f.path));
    }));
    // maps in Obsidian's link index (backlinks, graph), and links kept through renames (M5, O3, ADR 0007)
    this.links = new LinkIndex(this); this.links.start();
    this.registerHoverLinkSource("zyx-maps", { display: "Zyx Maps", defaultMod: true });
    // a map, or an area of it, in a note (M5, O2)
    this.registerMarkdownCodeBlockProcessor("zyxmap", (source, el, ctx) => { ctx.addChild(new MapEmbed(el, this, source, ctx.sourcePath)); });

    this.addCommand({ id: "new-project", name: "New map project", callback: () => new NewProjectModal(this.app, (n, seed) => void this.newProject(n, seed)).open() });
    const withMap = (fn: (v: MapView) => void) => (checking: boolean) => {
      const v = this.app.workspace.getActiveViewOfType(MapView); if (!v) return false; if (!checking) fn(v); return true;
    };
    this.addCommand({ id: "export-svg", name: "Export map as SVG or PNG", checkCallback: withMap((v) => v.exportMap()) });
    this.addCommand({ id: "toggle-source", name: "Switch between map and text", checkCallback: withMap((v) => v.setMode(v.mode === "map" ? "source" : "map")) });
    this.addCommand({ id: "copy-problems", name: "Copy problems of this map", checkCallback: withMap((v) => { void navigator.clipboard.writeText(v.problemsText() || "No problems"); new Notice(v.problems.length ? "Problems copied" : "No problems"); }) });
    this.addCommand({ id: "fit", name: "Fit map to view", checkCallback: withMap((v) => v.fit()) });
    this.addCommand({ id: "regenerate", name: "Regenerate map", checkCallback: withMap((v) => void v.regenerate()) });
    this.addCommand({ id: "go-up", name: "Go up to the parent map", checkCallback: (checking) => { const v = this.app.workspace.getActiveViewOfType(MapView); if (!v?.model?.parent) return false; if (!checking) v.nav.up(); return true; } });
    this.addCommand({ id: "refresh-inherited", name: "Refresh outlines inherited from the parent map", checkCallback: (checking) => { const v = this.app.workspace.getActiveViewOfType(MapView); if (!v?.model?.parent) return false; if (!checking) void v.refreshInherited(); return true; } });
    this.addCommand({ id: "show-journeys", name: "Show journeys", callback: () => void this.showJourneys() });
    this.addCommand({ id: "copy-for-ai", name: "Copy map for an AI assistant", checkCallback: withMap((v) => { void navigator.clipboard.writeText(v.aiRequestText()); new Notice("Map and request copied: paste them into an AI chat"); }) });
    this.addCommand({ id: "lock", name: "Lock generated map", checkCallback: (checking) => { const v = this.app.workspace.getActiveViewOfType(MapView); if (!v || v.isLocked()) return false; if (!checking) void v.lock(); return true; } });
    this.addCommand({ id: "unlock", name: "Unlock generated map", checkCallback: (checking) => { const v = this.app.workspace.getActiveViewOfType(MapView); if (!v || !v.isLocked()) return false; if (!checking) v.unlock(); return true; } });
    this.addCommand({ id: "new-seed", name: "New seed for this map", checkCallback: withMap((v) => v.newSeed()) });
  }

  /** The Journeys panel, in the right sidebar (M5, O4). */
  async showJourneys() {
    let leaf = this.app.workspace.getLeavesOfType(JOURNEY_VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getRightLeaf(false)!; await leaf.setViewState({ type: JOURNEY_VIEW, active: true }); }
    void this.app.workspace.revealLeaf(leaf);
  }

  /** Open a map, at an area of it if given (from an embed). */
  async openMap(file: TFile, area: [number, number, number, number] | undefined, newTab: boolean) {
    const leaf = this.app.workspace.getLeaf(newTab ? "tab" : false);
    await leaf.openFile(file);
    if (area && leaf.view instanceof MapView) leaf.view.showArea(area);
  }

  /** ADR 0007: a project is a folder with `<name>.zyxmaps` and a root world map. */
  async newProject(name: string, seed?: number) {
    const active = this.app.workspace.getActiveFile();
    const paths = this.app.vault.getFiles().map((f) => f.path);
    let base = active?.parent?.path ?? "";
    if (active && projectOf(active.path, paths) !== null) base = ""; // never nest projects
    const dir = normalizePath((base && base !== "/" ? base + "/" : "") + name);
    if (this.app.vault.getAbstractFileByPath(dir)) { new Notice(`${dir} already exists`); return; }
    await this.app.vault.createFolder(dir);
    const rootName = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "world";
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    await this.app.vault.create(`${dir}/${name}.zyxmaps`, JSON.stringify({ _: "Managed by Zyx Maps. Edit the .zyxm maps, not this file.", ...newProjectFile(name, `${rootName}.zyxm`, id) }, null, 2) + "\n");
    const map = await this.app.vault.create(`${dir}/${rootName}.zyxm`, WORLD_TEMPLATE(name, seed ?? Math.floor(Math.random() * 100000)));
    await this.app.workspace.getLeaf(true).openFile(map);
  }
}

/** A new project's world: generated from its intent and a few named features, nothing drawn yet. */
const WORLD_TEMPLATE = (name: string, seed: number) => `---
zyxm: 0.1
name: ${name}
level: world
seed: ${seed}
size: 4096 x 2048
scale: 1 unit = 10 km
---

# Describe your world in the intent lines, change the names below, and save: whatever you do not
# draw is generated. Not happy with it? Press the dice button at the top right for another map (or run
# "New seed for this map"), or change a line and save again.
intent:
  "A large continent in the north, and a few islands around it."

terrain is layer():
  # Land you care about, by name. Without points, the generator places it; region says where.
  heartland is landmass(name="${name}", size=large, region=north)
  generate landmass(count=4, size=small)
  generate forest(count=10)

water is layer():
  generate river(count=30)

political is layer():
  capital is settlement(name="Capital", kind=capital, on=heartland)
  generate settlement(count=30, kind=village)
`;

/** A project's name, and optionally its world's seed (blank: a random one). */
class NewProjectModal extends Modal {
  constructor(app: App, private done: (name: string, seed?: number) => void) { super(app); }
  onOpen() {
    this.setTitle("New map project"); let value = "", seedText = "";
    const enter = (el: HTMLInputElement) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
    new Setting(this.contentEl).setName("Project name").addText((t) => { t.onChange((v) => (value = v)); t.inputEl.focus(); enter(t.inputEl); });
    new Setting(this.contentEl).setName("Seed").setDesc("Any whole number. The same seed and description always make the same world. Leave it empty for a random one.")
      .addText((t) => { t.setPlaceholder("random"); t.inputEl.addClass("zyx-maps-seed"); t.onChange((v) => (seedText = v)); enter(t.inputEl); });
    const submit = () => {
      const v = value.trim(); if (!v || /[\\/:*?"<>|]/.test(v)) { new Notice("Use a name without / \\ : * ? \" < > |"); return; }
      const s = seedText.trim(); if (s && !/^\d{1,9}$/.test(s)) { new Notice("The seed is a whole number, like 48213, or empty for a random one."); return; }
      this.close(); this.done(v, s ? Number(s) : undefined);
    };
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Create").setCta().onClick(submit));
  }
  onClose() { this.contentEl.empty(); }
}

export type { TFolder, TFile };
