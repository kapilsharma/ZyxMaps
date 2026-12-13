# 4. Work with an AI assistant

[← Change the map by hand](03-edit-on-the-map.md) · Next: [Cities and sub-maps →](05-cities-and-sub-maps.md)

A map is a text file, so an AI assistant can write it or change it: Claude, ChatGPT, or an AI that works in your files, such as Claude Code. This chapter shows how to give it what it needs, and how to fix what it gets wrong.

## Give the assistant the format

The assistant needs to know how `.zyxm` files are written. Give it [the .zyxm reference](../zyxm-for-ai.md), which was written for this.

**The quickest way:** run **Zyx Maps: Copy map for an AI assistant** (Ctrl+P, type `copy map`). It copies your map's text with a link to the reference and a request to make the map's lines match its intent. Paste it into the chat, and add anything else you want changed.

Or do it yourself:

- **In a chat (Claude, ChatGPT):** attach the file `zyxm-for-ai.md`, or paste its link: <https://github.com/kapilsharma/ZyxMaps/blob/main/ZyxMapsDocs/zyxm-for-ai.md>. Then paste your map's text: press **</>**, select all, copy.
- **An AI that works in your vault folder** (Claude Code and similar): tell it where the map is, for example `Eldmoor/eldmoor.zyxm`, and point it at the reference.

Then ask in plain words. For example:

> Here is the Zyx Maps format reference and my world map. Add a port city called Saltby on the east coast of Varra, a road from the capital to it, and a chain of three volcanic islands in the southern sea. Keep everything else as it is.

## Bring the change into your map

- **The AI edited the file itself:** the open map reloads on its own, a moment after the file changes on disk. You don't need to do anything.
- **The AI answered in a chat:** open the text with **</>**, select all, paste its new text over it, and go back to the map. Or copy only the lines it added into the right layer.

What happens next depends on the map's step (chapter 2):

- **Not locked yet:** the map is generated again from the new text, with the same seed.
  - On a **random world**, the generator follows the `world:` settings, and `generate` lines are not read: ask the AI to change those settings ("make it an archipelago with 8 states"), or lock first and then ask for changes.
  - On a world with **land of its own**, places the AI added without coordinates are placed by the generator.
- **Locked:** nothing generated changes. What the AI draws with positions of its own appears, and so do its renames and other overrides. What it asks the generator for does not, as a locked map is never generated again: ask the AI to draw those things with positions instead. Useful requests on a locked world: "rename the kingdom of Preia to Varrenmark", "make Saltby a monastery", "show the religions". Each is one line of text.

## When something is wrong

If the AI made a mistake in the text, the map still shows what it can, and the problem is listed under the map:

![A problem under the map](images/10-problems.png)

1. Run **Zyx Maps: Copy problems of this map** (Ctrl+P, type `copy problems`).
2. Paste them to the assistant: "Fix these problems." Each problem says which line is wrong and what is allowed there, so the assistant can fix it.
3. Bring the fixed text back as above. When the list is empty, the map is valid.

If the map is valid but not what you wanted:
- **Say what to change**, as you would to a person: "Move Saltby further north", "The islands should be smaller".
- **Ask for named places**, not exact coordinates: "a port called Saltby at the mouth of the Silverrun". The generator is better at placing things on the land it made than an AI guessing numbers.
- **To try a different layout**, run **New seed for this map** yourself (chapter 2). The AI's description stays and the world is made again.
- **To undo the AI's change**, press **Ctrl+Z** on the map. If the AI edited the file directly, use Obsidian's **File recovery** (Settings → Core plugins) or your Git history.

## For AI agents that run commands (optional)

An AI that can run programs can also check and look at its maps without Obsidian. This needs Node.js and a copy of the Zyx Maps source:

```sh
node tools/zyxm.ts check Eldmoor/eldmoor.zyxm                 # the same problems as under the map
node tools/zyxm.ts render Eldmoor/eldmoor.zyxm -o eldmoor.svg  # a picture of the map, generated
```

Next: [cities and other maps inside maps →](05-cities-and-sub-maps.md)
