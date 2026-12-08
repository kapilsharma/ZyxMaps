# ADR 0007: Map projects in the vault: one folder per project

Status: Accepted · Dec 7, 2026. From review: "each Zyx Maps project will be a folder" with a machine-readable project file; this ADR works out the details.

## Context

Each level of a map is its own `.zyxm` file ([ADR 0001](0001-zoom-model.md)). A vault can hold several unrelated Zyx Maps projects, for example two book series, or a novel and a game campaign. They may even use the same file names (`world.zyxm`, `capital.zyxm`).

Maps link to each other: a child has `parent`, and a parent has `submap(map=...)`. Those links must reach the right project. Obsidian resolves `[[...]]` links across the whole vault by shortest unique name, and it does not index links inside `.zyxm` files at all. Map-to-map links therefore cannot rely on Obsidian's link resolution.

Project-wide settings also need a home: units, default style, generator version, the root map, and cultures for name generation.

## Decision

1. **A Zyx Maps project is a folder** that contains one project file, `<Project name>.zyxmaps`. Example:

   ```text
   Thettana/                    ← project folder (any name, anywhere in the vault)
     Thettana.zyxmaps           ← project file: machine-readable settings
     thettana.zyxm              ← root map (world)
     regions/
       inner-sea.zyxm
     cities/
       zyx.zyxm
       zyx-old-town.zyxm
     .zyxmaps-cache/            ← generated geometry cache (hidden, disposable)
   ```

2. **A `.zyxm` file belongs to the nearest project folder above it.** Projects cannot be nested; creating one inside another is refused. A `.zyxm` file outside any project opens as a standalone map with default settings, and the editor offers to make a project for it.
3. **Map-to-map links are project-relative.**
   - `parent: [[thettana]]` and `submap(map=[[cities/zyx]])` are resolved by the plugin **inside the project folder only**, as a path relative to the project root, with the `.zyxm` extension optional.
   - A bare name is allowed when it is unique in the project.
   - A link that leaves the project, or matches two maps, is a validator error.
   So two projects can each have a `world.zyxm` without conflict, and the plugin updates these links when maps are moved or renamed inside the project.
4. **Links to notes stay normal Obsidian links.** `note=[[Chapter 3]]` resolves across the whole vault, like any Obsidian link, because notes are shared between projects. The plugin reports these links to Obsidian, so the note's backlinks show the map (O3).
5. **The project file is JSON, written by the plugin**:
   - format version;
   - a random project ID;
   - name;
   - root map;
   - units and scale;
   - default style;
   - generator version pinned for the project;
   - cultures and name-base choices.
   It is visible in the file explorer. Clicking it opens a project overview: the map tree, problems, and a regenerate-all command. It is machine-managed: the docs advise against editing it by hand. When it is hand-edited anyway, the plugin validates it and reports problems instead of failing or rewriting it silently.
6. **What is safe to edit by hand.** The **`.zyxm` maps are meant to be edited** by people and AI agents (ADR 0002, ADR 0006). The **project file and the cache folder are managed by the plugin.** The docs say this plainly, in the help and in the header line the plugin writes at the top of the project file.
7. **The cache lives in a hidden `.zyxmaps-cache/` folder inside the project.** It can be deleted at any time: everything in it is rebuilt from the `.zyxm` files. The docs recommend ignoring it in Git. Being hidden also keeps it out of the file explorer and out of search.
8. **Copying a project folder makes an independent project.** When the plugin sees two project files with the same ID, it gives the copy a new ID.

## Consequences

- Several projects coexist in one vault, with no name clashes between their maps.
- Moving a whole project folder keeps its links working, since they are relative.
- Map links are not Obsidian links, so Obsidian's own "rename and update links" does not cover them. The plugin must handle renames and moves inside a project, and keep the parent's `submap` line and the child's `parent` in step.
- Using a visible `<name>.zyxmaps` rather than a dot-file is deliberate. Obsidian hides dot-files from its file explorer, and as far as I know Obsidian Sync does not sync them, which could lose project settings between devices. Check this against Obsidian Sync before M1 ends.

## Alternatives considered

- **No project concept, with links resolved vault-wide:** simplest, but two projects with a `world.zyxm` break each other's links. Rejected.
- **A hidden `.zyxmaps` settings file:** keeps users away from it, but is invisible in Obsidian and may not sync. Rejected in favour of a visible, plugin-managed file.
- **Project settings in the root map's frontmatter:** one file fewer, but settings would mix with map content, and the root map could not be replaced. Rejected.
