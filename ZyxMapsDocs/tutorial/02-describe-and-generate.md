# 2. Describe your world and generate it

[← Your first map](01-first-map.md) · Next: [Change the map by hand →](03-edit-on-the-map.md)

The new world is only a starting point. In this chapter you describe the world you want, and Zyx Maps generates it.

## Write your description

1. Open the text with **</>**.
2. Replace the intent line with your own sentences, one per line, each in double quotes:

   ```text
   intent:
     "Two continents, east and west, divided by a narrow sea."
     "The western land is cold and mountainous; the eastern one green and warm."
   ```

3. Change the land to match. Move Eldmoor to the west, and add a second continent and a mountain range:

   ```text
   terrain is layer():
     heartland is landmass(name="Eldmoor", size=large, region=west)
     varra is landmass(name="Varra", size=large, region=east)
     peaks is mountain-range(name="The Grey Teeth", on=heartland, height=high)
     generate landmass(count=2, size=small)
     generate forest(count=10)
   ```

4. Go back to the map with **</>**.

There is no save button: Obsidian saves as you type. The map is generated again a moment after the text changes:

![Two continents and a mountain range](images/04-described.png)

### How to ask for things

- **A place you care about** gets a line with a short id (`varra`, `peaks`) and a `name=`. Without coordinates, the generator places it. Words like `region=west`, `size=large`, `on=heartland` or `place=river-mouth` tell it where and how.
- **More of something** is a `generate` line: `generate settlement(count=30, kind=village)`, `generate river(count=40)`, `generate forest(count=8)`, `generate landmass(count=3, size=small)`.
- **What the generator reads from the intent:** the words *archipelago*, *islands* or *isles* (without *continent*) give a world of islands. *One continent*, *pangea* or *supercontinent* give a single landmass. All other sentences are for you and for an AI assistant (chapter 4): say what the world is for.
- **Names:** places you name keep their names. Everything else gets a name made up in the sound of the culture living there.

Some useful lines:

```text
  inner_sea is sea(name="Inner Sea", hint="between heartland and varra")
  silverrun is river(name="Silverrun", from=peaks, to=inner_sea)
  harbour is settlement(name="Saltby", kind=port, on=varra, place=coast)
  kings_road is road(name="King's Road", from=capital, to=harbour, kind=highway)
```

The full list of what you can write is in [the .zyxm reference](../zyxm-for-ai.md). It was written for AI assistants, but it is plain enough to read yourself.

## Didn't like the result?

There are three ways to get something different, from small to large.

### Same description, another world: a new seed

Run **Zyx Maps: New seed for this map** (Ctrl+P, type `new seed`). The seed in the header changes, and the generator makes a different world from the same description. Your named places are still there, with the same names. Their shapes and positions change.

![The same description with another seed](images/05-new-seed.png)

Run it as many times as you like. When a world appears that you like, keep it; the seed is saved in the text. If you went one too far, press **Ctrl+Z** on the map to go back to the previous seed.

### Change what you asked for

Change any line of the text and the map follows: a bigger continent (`size=huge`), another region (`region=south`), more villages (`count=60`), a new named place. The seed stays the same, so parts you didn't change stay much the same.

### Make it again exactly: Regenerate map

**Zyx Maps: Regenerate map** throws away the saved result and generates again from the same text and seed. You get the same map. Use it only when the map looks out of date, for example after updating the plugin.

> Generated maps are saved in a hidden `.zyxmaps-cache` folder inside your project, so they open quickly next time. You can delete it at any time; maps are generated again from their text.

## Mistakes in the text

If a line has a mistake, the map keeps showing what it can, and a **problem** appears under the map. It gives the line number, what is wrong, and often a suggestion: *"`kind` must be one of: …"*, *"Did you mean `mountain-range`?"*. Click a problem to jump to its line in the text. See chapter 4 for problems in more detail.

Next: [change the map by hand →](03-edit-on-the-map.md)
