# 3. Change the map by hand

[← Describe your world](02-describe-and-generate.md) · Next: [Work with an AI assistant →](04-working-with-ai.md)

Everything on the map can be changed with the mouse, including what the generator made. Every change becomes a line in the text, so you can always see and undo it.

The tools appear once the map is locked or was started empty (chapter 2); while it is still being generated, the map is only for looking at. Maps drawn by hand from the start, such as district maps, have the tools straight away.

## Select something and change it

1. Make sure the **Select** tool (the arrow at the top of the toolbar, key **V**) is active.
2. Zoom in on a village and click its dot. The **inspector** opens on the right:

   ![The inspector of a generated village](images/06-inspector.png)

3. Click the name field, type a new name (for example `Hollow Ferry`) and press **Enter**. The name changes on the map.

What the inspector offers:

| Part | What it does |
| --- | --- |
| Name | The name shown on the map |
| Shown from rank | How important the place is. Rank 1 and 2 are shown on the whole map; rank 3 from 3× zoom, 4 from 6×, 5 from 12×. Raise a village to rank 2 to see it on the overview |
| Note | Link this place to a note in your vault (chapter 6) |
| Keep as hand-drawn | Generated things only: write it into your text as if you had drawn it, with all its points, so that you or an AI assistant can read and change it there |
| Show in text | Jump to its line in the text |
| Delete | Remove it (the **Delete** key does the same) |

**Move** something by dragging it: click it first, then drag. When a river, road or coast is selected and you are zoomed in enough, its points show as handles: drag a handle to move that point, or **Alt-click** a handle to remove it. A continent's coast has many points close together, so zoom in close until the handles appear. For bigger changes to a coast, paint with the brush instead (below).

![Points of a coastline, zoomed in](images/07c-coast-handles.png)

**Move an island or a continent** the same way: click the land, then drag it. Everything on it comes along: its towns, rivers, roads, forests, mountains and the colours of its land.

![An island moved with everything on it](images/07b-move-island.png)

- Hold **Alt** while dragging to move only the coastline, and leave what is on it where it is.
- In the text, the move is one setting on the land, `shift="235,94"`: how far it moved, east and south. Moving it again changes that setting. Delete the setting to put the land back.

**Undo** with **Ctrl+Z**, redo with **Ctrl+Y** (Cmd on a Mac). Click the map first, so that it has the keyboard.

### Changes to generated things

The village you renamed was made by the generator, so it has no line of its own in your text. Zyx Maps records your change at the end of the text instead, in a section called `overrides`:

```text
overrides:
  edit generated.settlement.53(name="Hollow Ferry")
```

This is an **override**: `generated.settlement.53` is the village's id, and the rest is what you changed. A deletion is `delete generated.marker.17`. The map is locked, so what the generator made never changes, and the override always finds its village. Delete the line to undo the change.

The inspector says when you are changing something generated: *"Generated: your changes are saved as overrides, short lines at the end of the text."*

> Maps made before locking existed may have overrides with `at="x,y"`: where the feature was, so that the override could find it after the map was generated again. They still work. If one can't find its feature, a problem under the map offers **Re-attach** (pick another feature) and **Remove**.

## Draw and paint

Choose a tool in the toolbar, or press its key. A hint at the bottom of the map says how each one works. **Esc** goes back to Select. **Right-drag** pans the map with any tool.

### Paint land

1. Press **B** (Brush). A small panel shows **Land** and a **Size** slider.
2. Drag over open sea. A new island appears where you paint.

   ![A new island painted with the brush](images/07-brush.png)

- Paint next to existing land and it grows. If that land was generated, its new outline is saved as an override.
- Hold **Alt** while painting to paint water instead: cut bays, channels and lakes.
- **[** and **]** change the brush size.
- The menu in the panel also paints **forest** (or clears it) and **regions**, such as a kingdom's territory.

### The other tools

| Tool | Key | Use |
| --- | --- | --- |
| River | R | Drag to draw a river from source to mouth, or click points and press **Enter**. Tick *Flow downhill* to click only the source: the river finds its own way to the sea |
| Road | O | Draw a road. The panel chooses highway, road, path or sea route |
| Border | D | Draw a border line (on a city map: a wall) |
| Label | L | Click to place a text, or drag a curve for the text to follow |
| Stamp | S | Place symbols: mountains, hills, volcanoes, trees, pines, palms, reeds. Click for one, drag for a row, tick *Scatter* to spread them. **Alt-drag** erases symbols |
| Sub-map | M | Make a city or region map of an area (chapter 5) |
| Journey | J | Draw a character's route (chapter 6) |

Details of every tool: [the tools](tools.md).

Next: [work with an AI assistant →](04-working-with-ai.md)
