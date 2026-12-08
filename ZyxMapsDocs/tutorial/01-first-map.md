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
- the world map open in a tab. For a moment it says *Generating…*, then a world appears: a large continent in the north named after your world, a few islands, mountains, rivers, forests, towns and villages, all with names.

![A new world, just generated](images/02-new-world.png)

The project is created next to the note you had open; with nothing open, at the top of your vault.

## Look around

- **Pan:** drag the map.
- **Zoom:** scroll the mouse wheel or pinch the trackpad. The map zooms toward the mouse pointer. Names of smaller places appear as you zoom in.
- **See the whole map again:** double-click an empty spot, or run **Zyx Maps: Fit map to view**.

On the left is the **toolbar**, with the tools for changing the map (chapter 3). At the top right of the tab are three buttons: the **dice** makes another map from the same description (chapter 2), **</>** shows the map's text, and the **download** button exports the map as a picture.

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

intent:
  "A large continent in the north, and a few islands around it."

terrain is layer():
  heartland is landmass(name="Eldmoor", size=large, region=north)
  generate landmass(count=4)
  generate forest(count=10)

water is layer():
  generate river(count=30)

political is layer():
  capital is settlement(name="Capital", kind=capital, on=heartland)
  generate settlement(count=30, kind=village)
```

- **The part between the `---` lines** is the map's header: its name, its level (a world), its **seed**, and its size.
- **`intent:`** holds sentences that say what the world should be like.
- **The layers** (`terrain`, `water`, `political`) group what is on the map. `heartland is landmass(...)` asks for a continent called Eldmoor, in the north. `capital is settlement(...)` asks for a capital on it. The `generate` lines ask for more of something: 4 islands (of mixed sizes, as no size is given), 10 forests, 30 rivers, 30 villages.
- Lines starting with `#` are comments, notes for you that the map ignores.

Nothing here has coordinates. Everything was placed by the generator. Press **</>** again to go back to the map.

Next: [describe your own world →](02-describe-and-generate.md)
