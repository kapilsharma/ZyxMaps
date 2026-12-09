# 6. Notes, journeys, styles and export

[← Cities and sub-maps](05-cities-and-sub-maps.md) · [Tutorial home](HOME.md)

## Link places to your notes

1. Select a place on the map (Select tool, click it).
2. In the inspector, under **Note**, click **Link a note…**, then pick a note, or type a new name to create one.

From then on:
- the place's note opens when you click the link in the inspector;
- **Ctrl-click** (Cmd-click) the place on the map to open its note in a new tab;
- hold **Ctrl** and hover over the place to preview the note;
- the note's **backlinks** list the map.

Renaming the note in Obsidian keeps the link working. In the text, a linked place has `note=[[Note name]]`.

## Draw a character's journey

1. Press **J** (the Journey tool). In the panel, type who travels, for example `Wren`.
2. Click the places the journey passes through, in order. A click on an empty spot adds a marker there.
3. Press **Enter** to finish.

The journey is drawn as a dashed line, with each stop numbered. Run **Zyx Maps: Show journeys** to see every character's journeys across all the maps of the project. A journey can continue on a city map: give each part a number (`part=1` on the world, `part=2` in the city).

## Put a map in a note

In any note, add a code block like this:

````markdown
```zyxmap
map: [[eldmoor]]
height: 320
```
````

The note shows the map. Click it to open the map. To show only part of a map, add `area: x y width height`, in the map's own units; the map is 4096 wide. `names: all` shows every name. The picture in the note updates when the map changes.

## Styles

A map can be drawn in two styles:
- **atlas** (the default): colours, relief, blue sea.
- **parchment**: sepia ink on old paper, with ripple lines along the coasts.

In both styles a random world's states, provinces, cultures and religions keep their own colours, markers show their symbols, and the export draws them as the map does.

For one map, add `style: parchment` to its header, between the `---` lines. For the whole project, open the project file `<name>.zyxmaps` in a text editor and set `"style": "parchment"`. Maps without a `style:` of their own follow it.

## Export a picture

Press the **download** button at the top right of the map, or run **Zyx Maps: Export map as SVG or PNG**:

![The export dialog](images/11-export.png)

| Choice | Meaning |
| --- | --- |
| Area | The whole map, or only what the view shows now |
| Style | The map's own style, or another one for this export |
| Format | **PNG** is a picture for anywhere. **SVG** can be scaled to any size without losing sharpness, good for printing and design programs |
| Width | The PNG's width in pixels, up to 16384 |
| Pixel density | 2× or 3× draws names and lines larger, for print |
| Every name | Show all names, or only those the map shows at that zoom |

The file is saved next to the map (`eldmoor.png`). A new export replaces the old one.

---

That's the whole tour. The [tools page](tools.md) describes every button and key, and [the reference](../zyxm-for-ai.md) describes everything a map's text can say.
