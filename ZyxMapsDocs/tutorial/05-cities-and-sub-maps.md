# 5. Cities and other maps inside maps

[← Work with an AI assistant](04-working-with-ai.md) · Next: [Notes, journeys, styles and export →](06-notes-journeys-export.md)

A world map shows a city as a dot. To see its streets, make a **sub-map**: a separate city map of a small area of the world, which you can zoom into straight from the world map.

## Make a city map

Your world must be locked first (chapter 2): a sub-map is made from a finished map. If it isn't, the Sub-map tool says so.

1. On the world map, zoom in on the place for your city, for example the Capital.
2. Press **M** (the Sub-map tool).
3. Drag a rectangle around the city and a little land around it. A small rectangle is right: a city is a few kilometres across, a speck on a world map.
4. A dialog asks for a **Name** and a **Level**. Type `Capital`; the level is already *City*. Press **Create**.

   ![The new sub-map dialog](images/08-submap-dialog.png)

Zyx Maps creates `Eldmoor/cities/capital.zyxm`. It adds a `submap(...)` line to the world's text, which ties the two maps together.

## Open the city

Open `capital.zyxm` from the file explorer, or zoom into the rectangle on the world map (below). The city is generated:

![The new city, generated inside the world's coast and river](images/09-city.png)

- **The coast and rivers come from the world.** The city map copies the world's land, water and rivers in that area. They stay as they are on the city map (you can't edit them there), so the two maps always line up.
- **Districts, a wall with gates, main roads and streets are generated.** Outside the wall are suburbs and farmland.
- **The breadcrumb** at the top (*Eldmoor › Capital*) takes you back to the world.

## Describe the city

Open the city's text with **</>**. It starts like this, under the copied outlines:

```text
intent:
  "Describe this city here, one sentence per line."

districts is layer():
  generate district(count=5)

streets is layer():
  wall is wall(gates=4)
  generate road(kind=street, count=60)
```

Name the districts your story needs, with a **hint** that says where:

```text
districts is layer():
  old_town is district(name="Old Town", kind=noble, hint="north bank, centre")
  docks is district(name="The Docks", kind=harbour, hint="river mouth")
  market is district(name="Saltmarket", kind=market, hint="between the bridges")
  generate district(count=3)
```

The words the generator understands are listed in [the reference](../zyxm-for-ai.md#6-generation-leave-it-open): north bank, south bank, east bank, west bank, river mouth, harbour, coast, between the bridges, centre, edge. District kinds are market, harbour, noble, slums, temple, craft, residential, castle and farmland.

While the city is still being generated, its panel at the top right sets how many districts and streets and how many gates the wall has (each is one of the lines above). When you like it, press **Lock and start editing…**, as for the world (chapter 2).

For full control, after locking, draw a district with the **Brush** (B, then choose *District*), or draw the wall with the **Wall** tool (D).

## Zoom from the world into the city

Open the world map and zoom in, with the mouse wheel, on the city's area. As you get close, the city map fades in over the world. Keep zooming, and the tab switches to the city map. Zoom out, and you are back on the world.

- Hold **Ctrl** (Cmd on a Mac) on a map to see the outlines of all its sub-maps, with their names. Click an outline to fly into it.
- **Zyx Maps: Go up to the parent map** takes you up one level.

## When the world changes

If you change the world where the city is (paint the coast, move the river), the city's copied outlines are out of date. The city map then shows the problem *"The outlines inherited from Eldmoor are out of date"*, with a **Refresh** button. Press it. Only the copied outlines change; your districts and edits stay.

## Regions and districts

The same tool makes other levels. A large rectangle on a world gives a **region** map, a more detailed part of the world. A rectangle on a city gives a **district** map. District maps are not generated yet: you draw them by hand on top of the city's outlines.

### A region of a random world

On a random world, the kind made with the panel in chapter 2, a region is that part of the world drawn again at finer detail. Here a rectangle is dragged over part of an island on a locked random world, and named *Cora Coast*:

![A large rectangle on a world: the level is Region](images/09b-region-dialog.png)

![The region: the same kingdoms, towns and roads, with a finer coast, hills and forests](images/09c-region.png)

- **Everything on the world comes along:** its coast, lakes and rivers, its towns with their names, its roads, its kingdoms, provinces, cultures and religions, and its markers. They're in the same places and have the same names.
- **What is new is the detail:** the coast and lake shores bend more finely, hills and mountains are drawn, and forests grow (with names).
- **New details** in the panel tries other bends of the coast, other forests and other hills. The towns, roads and borders stay. When you like it, press **Lock and start editing…**.
- **The region copies nothing into its text.** Until you lock it, it is drawn from the world as it is, so a change to the world shows in the region too. Once locked, it keeps what it has, and later changes to the world don't reach it.

### A city of a random world's town

A city map made around a town of a random world (or of one of its regions) starts from what the world knows about that town:

- the sub-map dialog suggests the town's name;
- the city's description says what it is, for example *"Zyx, the capital of the Principality of Cora: about 26,000 people, a port, walled, with a citadel."*;
- it gets more districts the bigger the town is, and a harbour, citadel, temple quarter, market or slums if the town has them;
- it has a wall only if the town is walled, with a gate where each of the world's roads comes in.

Next: [notes, journeys, styles and export →](06-notes-journeys-export.md)
