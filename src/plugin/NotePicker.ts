// Pick a note to link a feature to (M5, O3): any Markdown note in the vault, or a new one by name.
import { App, SuggestModal, TFile } from "obsidian";

type Choice = { file: TFile } | { create: string };

export class NotePicker extends SuggestModal<Choice> {
  constructor(app: App, private done: (c: { file: TFile } | { create: string }) => void) {
    super(app);
    this.setPlaceholder("Link a note: type to find one, or a new name to create it");
  }
  getSuggestions(q: string): Choice[] {
    const query = q.trim().toLowerCase();
    const files = this.app.vault.getMarkdownFiles()
      .filter((f) => !query || f.path.toLowerCase().includes(query))
      .sort((a, b) => b.stat.mtime - a.stat.mtime).slice(0, 50).map((file) => ({ file }));
    const exact = files.some((c) => c.file.basename.toLowerCase() === query);
    return q.trim() && !exact ? [...files, { create: q.trim() }] : files;
  }
  renderSuggestion(c: Choice, el: HTMLElement) {
    if ("file" in c) { el.createDiv({ text: c.file.basename }); el.createDiv({ cls: "zyx-maps-muted", text: c.file.parent?.path && c.file.parent.path !== "/" ? c.file.parent.path : "" }); }
    else el.createDiv({ text: `Create note "${c.create}"` });
  }
  onChooseSuggestion(c: Choice) { this.done(c); }
}
