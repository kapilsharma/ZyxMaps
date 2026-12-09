# ADR 0010: The `.zyxm` format for generated worlds

Status: Accepted · Dec 9, 2026 · [issue #8](https://github.com/kapilsharma/ZyxMaps/issues/8). Follows [ADR 0009](0009-azgaar-based-world-generation.md) decisions 5, 9 and 11; narrows [ADR 0006](0006-overrides.md) and [ADR 0008](0008-locked-maps.md) further.

## Context

Issues #3–#7 made random worlds from Azgaar's code, and the file format has not caught up:

- **What a world is made of has no place in the file.** The generator rolls the world type, the culture set and the numbers of cultures, states, towns and religions from the seed. Nobody can choose them, and nobody reading the file can tell what kind of world it is. ADR 0009 decision 9 promised a `world:` section for these options.
- **The new content is squeezed into old types:**
  - **States and provinces** are `region` features, one for each part over the sea, each carrying the state's name. Provinces are hidden one by one with `display=none`.
  - **Towns:** monasteries, caravanserais and trading posts become villages and towns.
  - **Markers:** 34 kinds of marker share 8 icons, so an inn shows as a camp.
  - **Religions and cultures** are generated but cannot be shown at all.
  - **Full names** such as "Kingdom of Preia" are lost.
- **Locking still works as before ADR 0009:** an unlock command, warning ZYXM040 for requests added after locking, and `at=` positions on every override, needed only because a map could be generated again.

The format is the contract with people and AI agents ([ADR 0002](0002-source-format.md)). Changes to it need a decision before code.

**Principles** (in review, Dec 9, 2026). The format may change as much as these need; staying close to Zyxd's conventions is a preference, not a rule. Each change below is checked against them.

1. **Easy for AI:** an AI agent can make the small changes a user asks for, easily.
2. **Copy-pastable:** the text, and the whole drawing, can be copied and pasted.
3. **Readable:** it is saved as plain text that a person can read.

More keywords are welcome. Every new one is written down in `zyxm-for-ai.md` and the tutorial, in the same change.

## Decision

### 1. The `world:` section: how a world is generated

A section after the frontmatter. Each line is optional, and a missing line or `random` means Azgaar's random roll.

```text
world:
  type: archipelago
  culture-set: high-fantasy
  cultures: 10
  states: 14
  provinces: 30
  towns: auto
  religions: 5
```

| Key | Values | Azgaar's random default |
| --- | --- | --- |
| `type` | `volcano`, `high-island`, `low-island`, `continents`, `archipelago`, `atoll`, `mediterranean`, `peninsula`, `pangea`, `isthmus`, `shattered`, `taklamakan`, `old-world`, `fractious` | by weight: high island 19 in 100 … atoll 1 |
| `culture-set` | `all-world`, `european`, `oriental`, `english`, `antique`, `high-fantasy`, `dark-fantasy`, `random-names` | by weight |
| `cultures` | 1–30 | about 12 (capped by the set) |
| `states` | 0–30 | about 18 |
| `provinces` | 0–100: the share of towns that head a province, in % | about 20 |
| `towns` | `auto` or a number | `auto`: from the land |
| `religions` | 0–10: organized religions and cults (folk religions come with the cultures) | about 6 |

**More keys** (the panel shows them under "More"):

| Key | Values |
| --- | --- |
| `size-variety` | 0–10: how unequal cultures and states are in size |
| `growth` | 0.1–2: how far they spread |
| `temperature` | `"equator, north pole, south pole"` in °C, like `"27, -18, -20"` |
| `rain` | 0–500, as a % of normal |
| `globe` | `"size, latitude, longitude"` in %: how much of the planet the map shows and where |

- **Where the section applies:** only a random world reads it. A map with land of its own, and region and city maps, are generated as before (#12 brings child maps over).
- **The seed stays in the frontmatter:** the same `world:` lines and seed always give the same world.
- **Keys:** misspelled keys and values out of range get a problem with a suggestion, as other lines do.
- **At lock:** locking writes what each `random` line rolled, so the file of a finished world says what it is (`type: archipelago`). After locking the section is only a record; nothing reads it again.

### 2. New feature types for what the generator makes

| Type | Geometry | Attributes beyond the common ones |
| --- | --- | --- |
| `state` | area, in parts | `form` (`Monarchy`, `Republic`, `Union`, `Theocracy`, `Anarchy`), `form-name` (`Kingdom`, `Khanate`, `Free City`…), `full-name` ("Kingdom of Preia"), `capital` (a settlement), `culture`, `religion`, `color` |
| `province` | area, in parts | `state`, `form-name` (`County`, `Earldom`, `Colony`…), `full-name`, `capital`, `color` |
| `culture` | area, in parts | `language` (the name list it speaks: `english`, `japanese`, `sylvan`…), `kind` (`generic`, `naval`, `highland`, `river`, `lake`, `nomadic`, `hunting`), `color` |
| `religion` | area, in parts | `kind` (`folk`, `organized`, `cult`, `heresy`), `form` ("Monotheism", "Dark Cult"…), `deity` ("Dorn, The Emerald Elk"), `origin` (a religion), `color` |

- **Hand-drawn regions stay:** `region` keeps its meaning, a region you draw and name yourself. Generated states and provinces stop using it.
- **The `name` is the short name** ("Preia"), shown on the map; `full-name` is for notes, the inspector and exports.
- **Links between features** are by name, as elsewhere in the format: `capital=preia_city` or `state=preia`.

**Areas in parts.** A state can hold a mainland and three islands. An area's block of points may have several parts, separated by `|`:

```text
preia is state(name="Preia", form-name="Kingdom", full-name="Kingdom of Preia"):
  1200,400 1300,410 1320,500 1210,520 | 1400,600 1440,610 1430,650
```

A block without `|` is one part, so all existing files stay valid. The name is drawn once, on the largest part.

### 3. Changes to existing types

- **`settlement`:**
  - **New kinds:** `monastery`, `caravanserai` and `trading-post`, Azgaar's other town groups.
  - **Ports:** `port=yes` marks a port of any size (a port city stays a city). `kind=port` still reads, as a town that is a port.
  - **New attributes:** `state`, `religion`, and the town's features as yes/no: `walls`, `citadel`, `temple`, `shanty`, `plaza`. These are for the inspector, a sub-map's starting point, and later drawing.
- **`road`:** `kind=trail` for Azgaar's trails, between `road` and `path`.
- **`marker`:**
  - **`kind`** is one of Azgaar's types: `volcano`, `hot-spring`, `water-source`, `bridge`, `inn`, `lighthouse`, `waterfall`, `battlefield`, `dungeon`, `lake-monster`, `sea-monster`, `hill-monster`, `sacred-mountain`, `sacred-forest`, `sacred-pinery`, `sacred-palm-grove`, `brigands`, `pirates`, `statue`, `ruins`, `library`, `circus`, `joust`, `fair`, `canoe`, `migration`, `dance`, `mirage`, `cave`, `portal`, `rift`, `disturbed-burial`, `necropolis`, `encounter`.
  - **Drawing:** each kind is drawn with its own symbol (#9).
  - **`icon`** stays for your own markers, and `text` keeps the legend.

### 4. Which kinds of feature are shown: `show:`

A frontmatter line lists the generated kinds of feature drawn on the map, as Azgaar's layer buttons do:

```text
show: states, towns, roads, markers
```

- **Default:** with no `show:` line, states, towns, roads, rivers, lakes and markers are shown, and provinces, cultures and religions are not, as in Azgaar.
- **Changing it:** the panel and the edit toolbar change this one line (#9, #10), and Ctrl+Z undoes it.
- **Per feature:** `display=none` on a single feature still hides that one.

### 5. Steps and locking, as ADR 0009 decided

- **Frontmatter `generation:`:**
  - no line: step 1;
  - `locked`: step 2, from the snapshot;
  - `none`: step 2, started empty.
- **No unlock:** the Unlock command goes, and so does warning ZYXM040. A request added after locking is not something to warn about any more: in step 2 there is nothing to generate.
- **Overrides on a locked map** find their feature by id alone: the snapshot never changes, so ids never change. The editor stops writing `at=`, and the validator stops asking for it. Overrides with `at=` in older files still work as before, until those maps are converted (#12).

### 6. What a map file looks like

**Step 1, a new world:**

```text
---
zyxm: 0.1
name: Thettana
level: world
seed: 48213
size: 4096 x 2048
---

intent:
  "A world of island kingdoms for a seafaring story."

world:
  culture-set: high-fantasy
  states: 12
```

**Step 2, after locking:** the same file, with:
- `generation: locked` in the frontmatter;
- the `world:` lines resolved;
- the edits made since then (layers, overrides).

```text
overrides:
  edit generated.state.3(name="Varrenmark", full-name="Grand Duchy of Varrenmark")
  delete generated.marker.17
  edit generated.settlement.204(kind=monastery, name="Saint Orrin's")
```

### 7. Against the principles

- **Easy for AI:**
  - every new thing follows patterns an agent already writes: `key: value` lines, `name is type(attr=value)`, and overrides by id;
  - asking to "rename the kingdom", "make Saltby a monastery" or "show the religions" is one line each.
- **Readable:** the new words are English map words (state, province, full-name, trail, monastery). `|` between the parts of an area is the only new mark.
- **Copy-pastable:** a feature, a layer, an override or the `world:` section pasted into another map works there. One gap, inherited from ADR 0008:
  - **The gap:** the generated part of a locked world lives in its snapshot file (`<map>.locked.json`), not in the `.zyxm` text. Pasting only the text gives the right world as long as the plugin's generator is the same version, because the seed and the resolved `world:` lines are in the text. With a later generator, it gives another world, with a warning.
  - **Remedies considered** (option (a) chosen in review, Dec 9, 2026):
    - (a) keep this, as ADR 0008 decided;
    - (b) at lock, write the parts people edit by name into the text, in `generated:` (states, provinces, towns, markers: names, kinds and positions), and keep only the heavy geometry (relief, coasts, rivers, roads, borders) in the snapshot;
    - (c) write everything into the text, which ADR 0008 rejected as too long to read (a world is about 1 MB).

### 8. Decided in review (Dec 9, 2026)

- **States and provinces** are their own types, not `region` kinds.
- **`|`** separates the parts of an area.
- **`show:`** is in the map's file, so each map keeps its own and Ctrl+Z undoes a change.
- **The climate and globe keys** come with this issue.
- **The snapshot gap:** option (a). The generated part of a locked world stays in its snapshot file. Writing the named parts into the text, option (b), can come later as its own issue.

## Consequences

- **The format grows** by 4 types, a section, a frontmatter line, multi-part areas, and some attributes and kinds. Each is written down in `zyxm-for-ai.md` (kept in step by its test) and in the tutorial, and the validator learns each new name, with suggestions for misspellings.
- **The renderer has more to draw:** multi-part areas, generated kinds hidden by `show:`, and labels once per feature. Areas in parts are drawn in this issue; the marker symbols, state colours and borders come with #9.
- **The snapshot** (ADR 0008) stores the new features as it stores the others, so a locked world keeps its states, religions and markers exactly.
- **Older maps:** maps made before this change read as before. Random worlds generated before it and not locked change kind of feature (`region` becomes `state`) the next time they are generated. They are test maps, and #12 converts them.
- **The format version** stays `0.1`: the plugin is not published, and old files still read.

## Alternatives considered

- **Keep states and provinces as `region` with more kinds:** no new types, but a hand-drawn region and a generated state would be the same thing, and provinces, cultures and religions would all have to fit `region`'s attributes. Rejected in this proposal.
- **One feature for each part of a state:** no new geometry syntax, but one state becomes several features with the same name, labelled several times, renamed several times. Rejected.
- **Hide provinces and religions one by one (`display=none` on each):** works today, but showing all provinces means editing a hundred lines. Rejected for `show:`.
- **Keep the options only in the plugin's settings:** nothing for an AI agent to read or write, and a map file would not say how it was made. Rejected by ADR 0009 decision 9.
- **Write the resolved `random` values at once, in step 1:** the file would change on every press of the dice. Rejected: they are written once, at lock.
