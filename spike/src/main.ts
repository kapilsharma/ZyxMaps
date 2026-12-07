import { Plugin, WorkspaceLeaf } from "obsidian";
import { MapView, VIEW_TYPE, RendererName } from "./view/MapView.ts";
import { generateWorld, World } from "./world/synth.ts";

export default class ZyxMapsSpike extends Plugin {
  private world: World | null = null;

  getWorld(): World {
    if (!this.world) this.world = generateWorld({ seed: 4821 });
    return this.world;
  }

  async onload() {
    this.registerView(VIEW_TYPE, (leaf: WorkspaceLeaf) => new MapView(leaf, this));
    for (const r of ["svg", "svg-static", "canvas", "pixi"] as RendererName[]) {
      for (const lod of [false, true]) {
        this.addCommand({ id: `open-${r}${lod ? "-lod" : ""}`, name: `Open synthetic world: ${r}${lod ? " + level of detail" : ""}`, callback: () => void this.open(r, lod) });
      }
    }
    // Debug/automation handle for the spike benchmark driver (bench/run.mjs). Spike only.
    (window as unknown as Record<string, unknown>).zyxSpike = this;
  }
  onunload() { delete (window as unknown as Record<string, unknown>).zyxSpike; }

  async open(r: RendererName, lod: boolean): Promise<MapView> {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf("tab"); await leaf.setViewState({ type: VIEW_TYPE, active: true }); }
    this.app.workspace.revealLeaf(leaf);
    const view = leaf.view as MapView;
    await new Promise((res) => requestAnimationFrame(res));
    await view.mount(r, lod);
    return view;
  }
}
