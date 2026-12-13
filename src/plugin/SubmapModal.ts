// The dialog for a new sub-map (M4, Z2): its name and level.
import { App, Modal, Setting } from "obsidian";
import type { SubLevel } from "../engine/submap.ts";

export class SubmapModal extends Modal {
  private name: string;
  constructor(app: App, private level: SubLevel, private done: (r: { name: string; level: SubLevel } | null) => void, defaultName?: string, private fromWorld = false) {
    super(app);
    this.name = defaultName ?? (level === "region" ? "New region" : level === "city" ? "New city" : "New district");
  }
  private result: { name: string; level: SubLevel } | null = null;

  onOpen() {
    const { contentEl } = this; contentEl.empty();
    this.setTitle("New sub-map");
    contentEl.createEl("p", { cls: "zyx-maps-muted", text: this.fromWorld
      ? "A new map for this area, one level down. A region is this world's part drawn at finer detail, with its towns, roads and borders; a city starts from the town there."
      : "A new map for this area, one level down. It gets this map's coast, lakes, rivers and mountain ranges there, read-only; you draw and generate the rest." });
    new Setting(contentEl).setName("Name").addText((t) => { t.setValue(this.name).onChange((v) => (this.name = v)); window.setTimeout(() => { t.inputEl.focus(); t.inputEl.select(); }, 0); t.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); this.submit(); } }); });
    new Setting(contentEl).setName("Level").addDropdown((d) => d.addOptions({ region: "Region", city: "City", district: "District" }).setValue(this.level).onChange((v) => (this.level = v as SubLevel)));
    new Setting(contentEl).addButton((b) => b.setButtonText("Create").setCta().onClick(() => this.submit())).addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()));
  }
  private submit() { if (!this.name.trim()) return; this.result = { name: this.name.trim(), level: this.level }; this.close(); }
  onClose() { this.contentEl.empty(); this.done(this.result); }
}
