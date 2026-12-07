// The view for a project file (`<name>.zyxmaps`, ADR 0007): the project's maps and their problems.
// The project file is managed by the plugin; this view never edits it.
import { TextFileView, TFile, WorkspaceLeaf } from "obsidian";
import { checkProjectFile } from "../engine/project.ts";
import { check } from "../engine/format/validator.ts";
import { resolveMapLink } from "../engine/project.ts";

export const PROJECT_VIEW = "zyx-maps-project";

export class ProjectView extends TextFileView {
  constructor(leaf: WorkspaceLeaf) { super(leaf); }
  getViewType() { return PROJECT_VIEW; }
  getIcon() { return "folder-tree"; }
  getDisplayText() { return this.file?.basename ?? "Project"; }
  getViewData() { return this.data; }
  clear() { this.data = ""; }
  setViewData(data: string) { this.data = data; void this.render(); }

  private async render() {
    const el = this.contentEl; el.empty(); el.addClass("zyx-maps-project");
    const { file, problems } = checkProjectFile(this.data);
    el.createEl("h2", { text: file?.name ?? this.file?.basename ?? "Project" });
    el.createEl("p", { cls: "zyx-maps-muted", text: "This project file is managed by Zyx Maps. Edit the maps (.zyxm files), not this file." });
    if (problems.length) { const ul = el.createEl("ul", { cls: "zyx-maps-project-problems" }); for (const p of problems) ul.createEl("li", { text: p }); }
    const dir = this.file?.parent?.path ?? "";
    const all = this.app.vault.getFiles();
    const paths = all.map((f) => f.path);
    const maps = all.filter((f) => f.extension === "zyxm" && (dir === "/" || dir === "" || f.path.startsWith(dir + "/")));
    const table = el.createEl("table", { cls: "zyx-maps-project-maps" });
    const head = table.createEl("tr"); for (const h of ["Map", "Level", "Problems"]) head.createEl("th", { text: h });
    for (const m of maps.sort((a, b) => a.path.localeCompare(b.path))) {
      const r = check(await this.app.vault.cachedRead(m), { resolveMap: (t) => resolveMapLink(t, m.path, paths).result });
      const level = r.doc.front?.find((f) => f.kind === "entry" && f.key === "level");
      const tr = table.createEl("tr");
      const a = tr.createEl("td").createEl("a", { text: m.path.slice(dir.length ? dir.length + 1 : 0) + (file?.root === m.path.slice(dir.length + 1) ? "  (root)" : "") });
      a.onclick = () => void this.app.workspace.getLeaf(false).openFile(m as TFile);
      tr.createEl("td", { text: level && level.kind === "entry" ? level.value : "?" });
      const errs = r.problems.filter((p) => p.severity === "error").length;
      tr.createEl("td", { text: r.problems.length ? `${errs} errors, ${r.problems.length - errs} warnings` : "none" });
    }
  }
}
