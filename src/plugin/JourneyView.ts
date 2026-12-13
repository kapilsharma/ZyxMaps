// The Journeys panel (M5, O4): every character's journey through the maps of a project, in order: each
// route with its numbered stops and their chapter notes. A stop opens its map there; a chapter opens the
// note. Follows the active map's project, and changes to its maps.
import { ItemView, TFile, type WorkspaceLeaf } from "obsidian";
import { buildModel } from "../engine/model/map.ts";
import { parse } from "../engine/format/parser.ts";
import { journeys } from "../engine/journey.ts";
import { projectOf } from "../engine/project.ts";
import { MapView } from "./MapView.ts";

export const JOURNEY_VIEW = "zyx-maps-journeys";

export interface JourneyHost { openMap(file: TFile, area: [number, number, number, number] | undefined, newTab: boolean): Promise<void> }

export class JourneyView extends ItemView {
  private project: string | null = null; private mapPath: string | null = null; private timer = 0;
  constructor(leaf: WorkspaceLeaf, private host: JourneyHost) { super(leaf); }
  getViewType() { return JOURNEY_VIEW; }
  getDisplayText() { return "Journeys"; }
  getIcon() { return "footprints"; }

  async onOpen() {
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.follow()));
    this.registerEvent(this.app.vault.on("modify", (f) => { if (f.path.endsWith(".zyxm")) this.later(); }));
    this.registerEvent(this.app.vault.on("rename", () => this.later()));
    this.follow();
  }
  private later() { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.refresh(), 400); }

  /** The project of the map in front, if any (else the one shown last). */
  private follow() {
    const v = this.app.workspace.getActiveViewOfType(MapView); const p = v?.file?.path; if (!p) { if (!this.mapPath) void this.refresh(); return; }
    this.mapPath = p; const paths = this.app.vault.getFiles().map((f) => f.path);
    const proj = projectOf(p, paths) ?? (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
    if (proj !== this.project) { this.project = proj; void this.refresh(); }
  }

  async refresh() {
    const el = this.contentEl; el.empty(); el.addClass("zyx-maps-journeys");
    if (this.project === null) { el.createDiv({ cls: "zyx-maps-muted", text: "Open a map to see the journeys of its project." }); return; }
    const root = this.project; const files = this.app.vault.getFiles().filter((f) => f.extension === "zyxm" && (root === "" || f.path.startsWith(root + "/")));
    const maps = []; for (const f of files) maps.push({ path: f.path, model: buildModel(parse(await this.app.vault.cachedRead(f)).doc) });
    const all = journeys(maps);
    el.createEl("h4", { text: "Journeys" + (root ? ` · ${root.split("/").pop()}` : "") });
    if (!all.size) { el.createDiv({ cls: "zyx-maps-muted", text: "No journeys yet. Draw one on a map with the Journey tool (J): click the places a character passes through." }); return; }
    for (const [who, parts] of all) {
      const sec = el.createDiv({ cls: "zyx-maps-journey" }); sec.createDiv({ cls: "zyx-maps-journey-who", text: who });
      let n = 0;
      for (const part of parts) {
        const found = this.app.vault.getAbstractFileByPath(part.mapPath); const map = found instanceof TFile ? found : null;
        const head = sec.createDiv({ cls: "zyx-maps-journey-map", text: `${part.mapName} · ${part.level}` });
        head.onclick = () => { if (map) void this.host.openMap(map, undefined, false); };
        const ol = sec.createEl("ol", { cls: "zyx-maps-journey-stops", attr: { start: String(n + 1) } });
        const span = Math.max(40, (maps.find((x) => x.path === part.mapPath)?.model.width ?? 1000) / 25);
        for (const st of part.stops) {
          n++; const li = ol.createEl("li");
          const a = li.createSpan({ cls: "zyx-maps-journey-stop" + (st.feature ? "" : " is-missing"), text: st.name, attr: { title: st.feature ? `Show ${st.name} on ${part.mapName}` : `${st.name} is not a place on ${part.mapName}` } });
          if (st.feature && map) a.onclick = () => void this.host.openMap(map, [st.x - span / 2, st.y - span / 3, span, (span * 2) / 3], false);
          if (st.note) {
            const note = st.note; li.appendText(" · ");
            const link = li.createEl("a", { cls: "internal-link", text: note, attr: { href: "#" } });
            if (!this.app.metadataCache.getFirstLinkpathDest(note, part.mapPath)) link.addClass("is-unresolved");
            link.onclick = (e) => { e.preventDefault(); void this.app.workspace.openLinkText(note, part.mapPath, e.ctrlKey || e.metaKey ? "tab" : false); };
          }
        }
      }
    }
  }
}
