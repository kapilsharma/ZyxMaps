# 2. Describe your world and generate it

[← Your first map](01-first-map.md) · Next: [Change the map by hand →](03-edit-on-the-map.md)

The new world is only a starting point. In this chapter you choose what kind of world it is, or describe land of your own, and Zyx Maps generates it. Then you lock it, and from then on it is yours to change by hand.

There are two ways to get a world:
- **A random world** (what a new project starts as): you choose its settings, such as the kind of land, how many states, which peoples, and the seed rolls the rest, as in Azgaar's Fantasy Map Generator. It comes with states, provinces, cultures, religions, towns, roads and markers.
- **Land of your own**: you write the continents and islands you want, by name, where you want them. The generator fills in the rest: rivers, forests, towns and villages. There are no states or provinces yet, which you draw yourself.

## Generate first, then edit: the generation panel

A map you have not locked yet is still being generated. While it is, the map is for looking at: the toolbar is hidden, and dragging pans the map. At the top right is the **generation panel**:

- **Seed** and what kind of world came out ("Seed 48213 · High Island, 17 states").
- On a random world, the **world options**: *Land* (world type), *Peoples* (culture set, cultures, religions) and *Politics* (states, provinces, towns), with more under *More* (climate, globe). Each shows what the seed rolled, greyed. Pick or type a value to fix it, and ↺ puts it back to random. Each change is one line in the `world:` section (see [below](#a-random-world-and-its-world-settings)), and **Ctrl+Z** undoes it.
- On a world with land of its own, a note, and a **Use a random world instead** button (see [below](#back-to-a-random-world)).
- On a city map, the **city options**: districts, streets and wall gates.
- On a region of a random world, a note that it is drawn from its world, and **New details** in place of New world (chapter 5).
- **Show**: ticks for what is drawn, the same as the `show:` line. A world with land of its own has no states, provinces, cultures, religions or markers, so it shows only towns, roads, rivers and lakes.
- **New world** (or **New city**): another one from a new seed. Options you fixed stay; random ones roll again. **Ctrl+Z** goes back.
- **Lock and start editing…**: when you like it, see [Lock it](#happy-with-it-lock-it).
- **Start with an empty map instead**: nothing is generated, just plain sea for you to draw on. **Ctrl+Z** goes back.

The fold button at the top of the panel shrinks it to a small **Generate** tab at the edge, so the map gets the whole view; click the tab to open it again.

## Choose the kind of world

The **World type** is the biggest choice: it decides how much land there is and its shape. Pick **Pangea** in the panel for one great landmass:

![The world type set to Pangea in the panel](images/02b-world-type.png)

The other types: *continents* (two or more large lands), *archipelago* (many islands), *high island* and *low island* (one large island), *mediterranean* (land around an inner sea), *peninsula*, *isthmus*, *volcano*, *atoll*, *shattered*, *taklamakan* (a dry land), *old world* and *fractious*. Press **New world** a few times for different worlds of the same type.

## A random world, and its `world:` settings

A world map that asks for no land of its own is a **random world**: the seed picks what kind of world it is, as in Azgaar's Fantasy Map Generator. A `world:` section under the intent sets what you want; any line you leave out, or write as `random`, is rolled from the seed:

```text
world:
  type: archipelago
  culture-set: high-fantasy
  states: 12
  religions: 5
```

- `type` is the kind of world: `continents`, `archipelago`, `pangea`, `high-island`, `mediterranean` and nine more.
- `culture-set` is where its peoples and their names come from: `european`, `oriental`, `antique`, `high-fantasy` and others.
- `cultures`, `states`, `provinces`, `towns` and `religions` are how many. `temperature`, `rain` and `globe` set the climate.

The full list is in the format guide, `zyxm-for-ai.md`. When you lock a random world, Zyx Maps writes into the section what each `random` line turned out to be, so the file says what kind of world it is.

A random world has more than land and towns:
- **states**, with their full names ("Kingdom of Preia");
- **provinces**, **cultures** and **religions**;
- **roads, trails and sea routes**;
- **markers** for places with a story, each drawn with its own symbol (an inn 🍻, a volcano 🌋, a sea monster 🦑);
- **mountains and hills** drawn as symbols.

Each state, province, culture and religion has its own colour, and a state's name curves along it, growing as you zoom in. Rivers widen toward the sea and grow with the zoom; trails and sea routes are dashed.

A `show:` line in the frontmatter chooses which of them are drawn, like the layer buttons of other map makers. `show: states, towns, roads, religions` adds the religions and leaves the markers and the mountain symbols out (`relief`). Without the line you see states, towns, roads, rivers, lakes, markers and relief. Changing it never generates the map again, and **Ctrl+Z** undoes it.

## Or: land of your own

To decide the land yourself, describe it in the text:

1. Open the text with **</>**.
2. Replace the intent line with your own sentences, one per line, each in double quotes. Then, in place of the `world:` section, write the land you want:

   ```text
   intent:
     "Two continents, east and west, divided by a narrow sea."
     "The western land is cold and mountainous; the eastern one green and warm."

   terrain is layer():
     heartland is landmass(name="Eldmoor", size=large, region=west)
     varra is landmass(name="Varra", size=large, region=east)
     peaks is mountain-range(name="The Grey Teeth", on=heartland, height=high)
     generate landmass(count=2, size=small)
     generate forest(count=10)

   water is layer():
     generate river(count=30)

   political is layer():
     capital is settlement(name="Capital", kind=capital, on=heartland)
     generate settlement(count=30, kind=village)
   ```

3. Go back to the map with **</>**.

There is no save button: Obsidian saves as you type. The map is generated again a moment after the text changes:

![Two continents and a mountain range](images/04-described.png)

Every seed now gives this land: two continents, two small islands, a mountain range. **New world** moves them around and makes new rivers and villages, but it never turns them into a pangea or an archipelago. For that, go back to a random world.

### The sentences and the lines

The generator follows the **lines** under the intent, not your sentences. Of the sentences, it reads only a few words (see below); the rest is for you, and for an AI assistant that turns them into lines (chapter 4). That is why step 2 above changes the lines as well: "two continents, east and west" became `region=west` and `region=east`.

If you change only a sentence, the map stays the same, and Zyx Maps tells you so a moment later:

![The intent changed, the map did not](images/04b-intent-notice.png)

### How to ask for things

- **A place you care about** gets a line with a short id (`varra`, `peaks`) and a `name=`. Without coordinates, the generator places it. Words like `region=west`, `size=large`, `on=heartland` or `place=river-mouth` tell it where and how.
- **More of something** is a `generate` line: `generate settlement(count=30, kind=village)`, `generate river(count=40)`, `generate forest(count=8)`, `generate landmass(count=3, size=small)`.
- **What the generator reads from the intent:** the words *archipelago*, *islands* or *isles* (without *continent*) give a world of islands. *One continent*, *pangea* or *supercontinent* give a single landmass. All other sentences are for you and for an AI assistant (chapter 4): say what the world is for.
- **Names:** places you name keep their names. Everything else gets a name made up in the sound of the culture living there. On a random world (no land of your own), the cultures come from one of several sets (all-world, European, oriental, high fantasy and others), each speaking its own name list, so one coast may sound English and the next Japanese or goblin. A random world also gets towns, states, provinces, religions, roads and markers: see [a random world](#a-random-world-and-its-world-settings) above.

Some useful lines:

```text
  inner_sea is sea(name="Inner Sea", hint="between heartland and varra")
  silverrun is river(name="Silverrun", from=peaks, to=inner_sea)
  harbour is settlement(name="Saltby", kind=port, on=varra, place=coast)
  kings_road is road(name="King's Road", from=capital, to=harbour, kind=highway)
```

The full list of what you can write is in [the .zyxm reference](../zyxm-for-ai.md). It was written for AI assistants, but it is plain enough to read yourself.

### Back to a random world

On a world with land of its own, the panel has a **Use a random world instead** button. It removes the land lines, and every line that asks the generator to place something (`generate` lines, places without a position, and what is on them), and keeps your sentences and anything you placed yourself. The world type and the other options come back to the panel. **Ctrl+Z** brings the lines back.

## Land of your own: didn't like the result?

There are three ways to get something different, from small to large.

### Same description, another world: a new seed

Press **New world** in the panel, the **dice** button at the top right of the tab, or run **Zyx Maps: New seed for this map** (Ctrl+P, type `new seed`). The seed in the header changes, and the generator makes a different world from the same description. Your named places are still there, with the same names. Their shapes and positions change.

![The same description with another seed](images/05-new-seed.png)

Press it as many times as you like, for ideas. When a world appears that you like, keep it; the seed is saved in the text. If you went one too far, press **Ctrl+Z** on the map to go back to the previous seed.

### Change what you asked for

Change any line of the text and the map follows: a bigger continent (`size=huge`), another region (`region=south`), more villages (`count=60`), a new named place. The seed stays the same, so parts you didn't change stay much the same.

For example, to make the sea between the continents wide and empty:

- **Wide:** the continents are `region=west` and `region=east`. Make them smaller (`size=medium`) and the sea between them grows. Or put them in opposite corners: `region=northwest` and `region=southeast`.
- **No islands in between:** delete the line `generate landmass(count=2, size=small)`. The generator then makes only the land you asked for.

### Islands of different sizes and shapes

The intent can't set the size of islands; their lines can. A `generate landmass` line without `size=` mixes sizes (mostly small, some tiny, a few medium). With `size=`, all its islands are about that size. For a mix you choose, use several lines:

```text
  generate landmass(count=1, size=medium)
  generate landmass(count=2, size=small, shape=long)
  generate landmass(count=3, size=tiny)
```

For an island that matters to your story, name it, and give it its own size, shape and place:

```text
  rhythwen is landmass(name="Rhythwen", size=medium, shape=long, region=southeast)
```

- **Sizes**, from small to large: `tiny`, `small`, `medium`, `large`, `huge`.
- **Shapes:**
  - `round` (the default) is longer than wide, with lobes and a bay or two;
  - `ragged` has more lobes and bays;
  - `long` is a chain;
  - `peninsula` is broad at one end and narrows to a point;
  - `crescent` is an arc;
  - `archipelago` is a cluster of islets.

### Let an AI change the lines for you

When you would rather write sentences than lines, let an AI assistant do the translating:

1. Write what you want in the intent, as sentences.
2. Run **Zyx Maps: Copy map for an AI assistant** (Ctrl+P, type `copy map`). It copies your map's text, with a request to make its lines match its intent and a link to the format reference.
3. Paste it into a chat with an AI (Claude, ChatGPT), and paste its answer over your text (**</>**, select all, paste).

Chapter 4 says more about working with an AI.

### Make it again exactly: Regenerate map

**Zyx Maps: Regenerate map** throws away the saved result and generates again from the same text and seed. You get the same map. Use it only when the map looks out of date, for example after updating the plugin.

> Generated maps are saved in a hidden `.zyxmaps-cache` folder inside your project, so they open quickly next time. You can delete it at any time; maps are generated again from their text.

## Happy with it? Lock it

Once you like the world, and certainly before you write chapters about it, **lock** it: press **Lock and start editing…** in the panel, or run **Zyx Maps: Lock generated map**. Zyx Maps asks first, since locking is final; press **Lock and edit**. The panel goes away and the toolbar comes back. A small **Locked** badge sits at the bottom right; its **Layers** button opens the same Show ticks.

- What the generator made is saved in a file next to your map, `eldmoor.locked.json`. Keep that file with the map: copy, sync and back it up together.
- From now on, nothing the generator made moves: not when you change the text, and not when a new version of Zyx Maps generates differently.
- Everything else still works: rename, move and delete places, paint, draw, add labels and notes (chapter 3). Moving an island still takes everything on it along.
- What you ask for after locking, such as a new `generate` line or a new place without a position, is not generated: a locked map is never generated again. Draw it instead, or ask an AI to (chapter 4).
- When you rename, move or delete something the generator made, the line written for it names it by its id alone, like `edit generated.settlement.12(name="Saltby")`.

Locking is final: there is no unlock. If you lock too soon, press **Ctrl+Z** on the map straight away. For a different world, make a new map.

## Mistakes in the text

If a line has a mistake, the map keeps showing what it can, and a **problem** appears under the map. It gives the line number, what is wrong, and often a suggestion: *"`kind` must be one of: …"*, *"Did you mean `mountain-range`?"*. Click a problem to jump to its line in the text. See chapter 4 for problems in more detail.

Next: [change the map by hand →](03-edit-on-the-map.md)
