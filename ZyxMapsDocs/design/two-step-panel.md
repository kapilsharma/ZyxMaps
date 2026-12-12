# Two-step map view: sketch for issue #10

A proposal for review, not yet built. The picture is [two-step-panel.png](two-step-panel.png), made from [two-step-panel.html](two-step-panel.html) over an export of a random world. It follows [ADR 0009](../adr/0009-azgaar-based-world-generation.md) (two steps) and [ADR 0010](../adr/0010-format-for-generated-worlds.md) (`world:`, `show:`, `generation: none`).

## Step 1: Generate

A map with no `generation:` line.

- **Panel:** floats on the right of the map, and folds into a tab at the edge. The dice stays at the top right of the view, as today.
- **No edit toolbar on the left:** nothing has been edited yet, so there is nothing to keep.
- **Options, each writing one line of the map's `world:` section:**
  - **Land:** world type. (Map size is fixed for now: see the decisions below.)
  - **Peoples:** culture set, number of cultures, number of religions.
  - **Politics:** states, provinces (% of towns), towns (auto or a number).
  - **More** (folded): size variety, growth, temperatures, rain, globe.
- **Random options:** an option left random shows in grey what it rolled this time ("random → Archipelago"). Setting it writes the line; **↺** puts it back to random by removing the line.
- **Show:** ticks for states, towns, roads, provinces, religions, markers and relief: the map's `show:` line.
- **New world** (the dice): a new seed; random options roll again, set ones stay. **Ctrl+Z** goes back to the previous world.
- **Lock and start editing…:** asks first (frame 3), then saves the snapshot, adds `generation: locked` and writes the rolled values into `world:`.
- **Start with an empty map instead:** adds `generation: none`, so the map is plain sea in step 2.

## Step 2: Edit

`generation: locked` or `none`.

- **Edit toolbar:** back on the left, unchanged.
- **Panel:** gone. A small **Locked** badge says why, and a **Layers** button opens the same Show ticks.
- **No way back:** there is no unlock. Ctrl+Z right after locking is the only way back.

## Also in #10

- **New map project** makes a random world in step 1: the description in `intent:`, a `world:` section with only a comment, and no landmass lines. (First moved to #13; brought back into #10 after testing showed a new project stuck with the same five islands on every seed.)
- **Use a random world instead:** on a world that draws its own land, the panel's note has a button that turns it into a random world (`toRandomWorld` in `settings.ts`), with Ctrl+Z to go back.
- **Show ticks** offer only what the map can draw: a world with land of its own, or a region, has no states, provinces, cultures, religions, markers or relief.
- **Sub-maps** go through the same two steps. A region uses the same panel, for its part of the world. A city gets a smaller panel: districts, wall, gates and streets.
- **Older maps** with landmass lines, such as the tutorial's Eldmoor, still open as they do now. (In #12 it was decided not to convert them: new generated test maps were made instead; see ADR 0011.)

## As built (#10)

- `src/plugin/GenerationPanel.ts` draws the panel, the folded tab and the step-2 badge; `src/engine/format/settings.ts` holds the one-line text edits behind each option (`setWorldSetting`, `setFront`, `setGenerateCount`, `setWallGates`), tested in `tests/settings.test.ts`.
- In step 1 the map is view-only (`MapEditor.setViewOnly`): no toolbar, dragging pans, tool keys do nothing, Ctrl+Z and Ctrl+Y still work.
- A world that draws its own land (landmass lines, such as Eldmoor) shows a note instead of the world options; a region shows a note that it is generated inside its parent's land.
- The lock asks first, from the panel and from the command.

## Decided in review (Dec 9, 2026)

Direction: generation matches Azgaar for now; editing after locking is where Zyx Maps will be strong later.

1. **Map size:** fixed for now (4096 × 2048 for a world). Asking for a size on new maps is low-priority issue [#14](https://github.com/kapilsharma/ZyxMaps/issues/14). The panel has no map size option.
2. **Amount of land:** left out. The world type decides it, as in Azgaar.
3. **City panel:** in step 1 every option the city generator reads can be changed, as in Azgaar's panel. Once locked, the city is changed by hand.
4. **Layers in step 2:** a small button over the map that opens the Show ticks, and hides again, to keep the most room for the map. Not part of the left toolbar.

## Questions asked in review

1. **Map size** changes how detailed the world is, not how large it is drawn: the same number of cells is spread over more land. Keep it in the panel, or leave the size as it is?
2. **Amount of land**, which the issue lists, is not one of Azgaar's options: the world type decides it. Leave it out, or add our own control?
3. **City panel:** which options? Districts, wall, gates and streets are what our city generator reads today.
4. **Layers in step 2:** a button over the map (as sketched), or a section of the left toolbar?
