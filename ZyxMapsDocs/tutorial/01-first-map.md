# 1. Your first map

[← Tutorial home](HOME.md) · Next: [Describe your world and generate it →](02-describe-and-generate.md)

## Install Zyx Maps

1. In Obsidian, open **Settings → Community plugins**. If community plugins are still off, press **Turn on community plugins**.
2. Press **Browse**, search for `Zyx Maps`, and open it.
3. Press **Install**, then **Enable**.

Zyx Maps works on desktop only: Windows, macOS and Linux. It does not use the internet, and everything it makes stays in your vault.

## Create a project

A project is a folder for one world and all the maps inside it.

1. Open the command palette: **Ctrl+P** (**Cmd+P** on a Mac).
2. Type `new map project` and choose **Zyx Maps: New map project**.
3. Type a name for your world, for example `Eldmoor`.
4. Leave **Seed** empty for a random world, or type a whole number. The seed picks which world the generator makes from your description: the same seed always makes the same world. To get the world shown in this tutorial, type `48213`. Press **Enter**.

   ![The New map project dialog](images/01-new-project-dialog.png)

You should see:
- a new folder `Eldmoor` in the file explorer, with two files: `Eldmoor.zyxmaps` (the project file; leave it alone) and `eldmoor.zyxm` (your world map);
- the world map open in a tab. For a moment it says *Generating…*, then a world appears, made the way Azgaar's Fantasy Map Generator makes one: land of the kind the seed picked (continents, islands, one great landmass…), mountains, rivers and lakes, states with their borders, towns, roads and places with a story, all with names.

![A new world, just generated](images/02-new-world.png)

The project is created next to the note you had open; with nothing open, at the top of your vault.

## Look around

- **Pan:** drag the map.
- **Zoom:** scroll the mouse wheel or pinch the trackpad. The map zooms toward the mouse pointer. Names of smaller places appear as you zoom in.
- **See the whole map again:** double-click an empty spot, or run **Zyx Maps: Fit map to view**.

At the top right is the **generation panel**: while a map is still being generated it is for looking at, and the panel holds its options (chapter 2). Once you lock the map, the **toolbar** appears on the left, with the tools for changing it (chapter 3). At the top right of the tab are three buttons: the **dice** makes another map from the same description (chapter 2), **</>** shows the map's text, and the **download** button exports the map as a picture.

## Look at the text

Press **</>** at the top right of the tab. The map is replaced by its text:

![The text of the new world](images/03-the-text.png)

It reads like this:

```text
---
zyxm: 0.1
name: Eldmoor
level: world
seed: 48213
size: 4096 x 2048
scale: 1 unit = 10 km
---

# Describe your world in the intent lines: they are for you, and for an AI assistant. The world itself comes from
# its seed and its world settings: set them in the panel at the top right, or write them under world:. Not happy
# with it? Press New world. Like it? Press Lock and start editing.
intent:
  "Describe your world here, one sentence per line."

world:
  # Leave a setting out, or write random, and the seed picks it. For example: type: continents, states: 12
```

- **The part between the `---` lines** is the map's header: its name, its level (a world), its **seed**, and its size.
- **`intent:`** holds sentences that say what the world is like. They are for you, and for an AI assistant (chapter 4).
- **`world:`** holds the world's settings: what kind of land, how many states, which peoples. It is empty, so the seed picks everything. The panel at the top right of the map writes these lines for you (chapter 2).
- Lines starting with `#` are comments, notes for you that the map ignores.

That is all. Nothing here has coordinates: everything on the map was made by the generator. Press **</>** again to go back to the map.

Next: [describe your own world →](02-describe-and-generate.md)
