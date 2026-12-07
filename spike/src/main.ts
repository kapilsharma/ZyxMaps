import { Plugin, WorkspaceLeaf } from "obsidian";
import { MapView, VIEW_TYPE, RendererName } from "./view/MapView.ts";
import { generateWorld, World } from "./world/synth.ts";
import { LinkedMaps } from "./linked/linked.ts";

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
    this.addCommand({ id: "linked-switch", name: "Linked maps (switch documents)", callback: () => void this.linked("switch") });
    this.addCommand({ id: "linked-crossfade", name: "Linked maps (cross-fade)", callback: () => void this.linked("crossfade") });
    // Debug/automation handle for the spike benchmark driver (bench/run.mjs). Spike only.
    (window as unknown as Record<string, unknown>).zyxSpike = this;
  }
  onunload() { delete (window as unknown as Record<string, unknown>).zyxSpike; }

  /** Spike: regenerate the synthetic world with other options. */
  regen(opts: Parameters<typeof generateWorld>[0]) { this.world = generateWorld({ seed: 4821, ...opts }); return this.world.stats; }

  async linked(mode: "switch" | "crossfade") {
    const view = await this.open("pixi", true);
    const lm = new LinkedMaps(view, this.app); lm.mode = mode;
    await lm.loadChildren(); view.invalidate();
    return { view, lm };
  }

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
