# The tools

[← Tutorial home](HOME.md)

Every tool, button, key and command of the map view. The tutorial chapters show them in use.

## Moving around

| Do | How |
| --- | --- |
| Pan | Drag the map (with the Select tool), or right-drag with any tool |
| Zoom | Mouse wheel or trackpad pinch, toward the pointer |
| See the whole map | Double-click an empty spot (Select tool), or **Fit map to view** |
| Go up to the parent map | The breadcrumb at the top, or **Go up to the parent map** |
| Into a sub-map | Zoom into its area, or hold **Ctrl** and click its outline |

## The generation panel (before locking)

A world, region or city map that is still being generated is for looking at: no toolbar, and dragging pans. The panel at the top right holds:

| Part | Does |
| --- | --- |
| Seed line | The seed, and what kind of world it made ("Seed 3 · Continents, 23 states") |
| World options (random worlds) | *Land*, *Peoples*, *Politics* and *More*: each shows what the seed rolled; type or pick a value to fix it (a line in `world:`), ↺ back to random |
| Use a random world instead (worlds with land of their own) | Removes the land lines and the lines asking the generator to place things; keeps the intent and what you placed (Ctrl+Z goes back) |
| City options (city maps) | Districts, streets and wall gates (the `generate` lines and the wall's `gates`) |
| Region note (regions of a random world) | Says that the region is drawn from its world, at finer detail (chapter 5) |
| Show | What is drawn (the `show:` line). A world with land of its own, or a region of one, offers only towns, roads, rivers and lakes |
| New world / New city / New details | A new seed; fixed options stay (Ctrl+Z goes back). On a region of a random world, **New details** changes only the bends of the coast, the forests and the hills |
| Lock and start editing… | Asks first, then locks the map: the panel goes, the toolbar comes |
| Start with an empty map instead | Nothing generated (`generation: none`); the toolbar comes (Ctrl+Z goes back) |
| Fold button | Shrinks the panel to a **Generate** tab at the edge; click the tab to open it |

After locking, a small **Locked** (or **Started empty**) badge sits at the bottom right; its **Layers** button opens the Show ticks.

## The toolbar

Shown once the map is locked or started empty, and always on district maps.

| Tool | Key | How it works | Options in its panel |
| --- | --- | --- | --- |
| Select and move | V | Click to select; drag the selected thing to move it (land takes everything on it along; **Alt-drag** moves only the coastline); drag a point handle to move one point; **Alt-click** a handle to remove it; **Delete** deletes | — |
| River | R | Drag to draw, or click points and press **Enter**; **Esc** cancels | *Flow downhill*: click the source only; the river runs downhill to the sea |
| Road (Street on city maps) | O | As River | Kind: highway, road, path, sea route (city: street, alley, road, path) |
| Border (Wall on city maps) | D | As River | Kind: national, regional, disputed |
| Label | L | Click to place text; drag a curve for the text to follow; type, then **Enter** | — |
| Brush | B | Drag to paint; **Alt** paints the opposite; **[** and **]** change the size | What: land, water, forest, clear forest, region, clear region (city: land, water, district, clear district, forest, clear forest); size |
| Stamp | S | Click for one symbol, drag for a row; **Alt-drag** erases | Symbol (and your own, see below); size; *Scatter* spreads them over the brush's width |
| Sub-map | M | Drag a rectangle; then name the new map and choose its level. The map must be locked first. On a generated world, a city's name is suggested from its town | — |
| Journey | J | Click the places in order (an empty spot adds a marker); **Enter** finishes | Who: the traveller |

**Esc** leaves a tool and goes back to Select. **Ctrl+Z** undoes and **Ctrl+Y** redoes (Cmd on a Mac). Click the map first so that it has the keyboard.

**Your own stamps:** put SVG files in a folder `stamps/<set name>/` inside your project. They appear in the Stamp tool under *Your stamps*.

## The inspector (Select, then click something)

| Part | Does |
| --- | --- |
| Name | Rename; **Enter** to confirm |
| Shown from rank | 1–5: from which zoom it is shown (1–2 always, 3 from 3×, 4 from 6×, 5 from 12×) |
| Note | Link a note, open it (Ctrl-click: new tab), or unlink it |
| Keep as hand-drawn | (Generated things) write it into your text as your own, with all its points |
| Show in text | Jump to its line |
| Delete | Remove (generated things: recorded as an override, `delete generated.…`) |

Things in a layer marked `locked=yes`, and outlines a sub-map copies from its parent, can be selected but not changed.

## Buttons at the top right of the map

| Button | Does |
| --- | --- |
| Dice | Try another map: a new seed, same description (Ctrl+Z goes back) |
| **</>** | Switch between the map and its text |
| Download | Export as SVG or PNG |

## Commands (Ctrl+P)

| Command | Does |
| --- | --- |
| New map project | A folder with a project file and a world map, generated from a starting description. Asks for a name and, optionally, a seed (empty: random) |
| New seed for this map | Another map from the same description (Ctrl+Z goes back). Not on a locked map. Also the **dice** button at the top right of a map |
| Regenerate map | Generate again from the same text and seed (the same map, freshly made). A locked map reads its saved file again |
| Lock generated map | Asks first (as **Lock and start editing…** in the panel), then saves what the generator made next to the map (`<map>.locked.json`); from then on it never changes, and it is never generated again (there is no unlock: Ctrl+Z right after locking undoes it). A random world's `world:` section gets what each setting rolled. Hand edits still work |
| Copy map for an AI assistant | Copy the map's text with a request to make its lines match its intent, to paste into an AI chat |
| Switch between map and text | Same as **</>** |
| Fit map to view | Show the whole map |
| Copy problems of this map | Copy the problem list, to paste to an AI assistant |
| Go up to the parent map | From a city to its world, and so on |
| Refresh outlines inherited from the parent map | Copy the parent's coast and rivers again after the parent changed |
| Show journeys | The panel with every character's journeys |
| Export map as SVG or PNG | The export dialog |

## Problems under the map

Each problem shows its line and a message saying what to write instead. Click one to jump to the line. Some have buttons:
- **Re-attach** or **Remove**: for an override that lost its feature (only in maps made before locking existed, whose overrides have `at=`).
- **Refresh**: for outlines that are out of date with the parent map.

On a locked map, one warning is about the lock: its saved file is missing. Put it back next to the map; until then the map is generated from its text, and may differ.
