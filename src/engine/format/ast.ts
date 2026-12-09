// .zyxm syntax tree: what the parser produces and the serializer prints. Engine code: no Obsidian,
// DOM or Pixi imports, erasable TypeScript only (runs directly in Node).

export interface Pos { line: number; col: number; } // 1-based

export interface FrontEntry { kind: "entry"; key: string; value: string; pos: Pos; comment?: string; }
export interface FrontComment { kind: "comment"; text: string; }
export type FrontItem = FrontEntry | FrontComment;

export interface Attr { key: string; raw: string; pos: Pos; } // raw value text exactly as written

/** One logical line of the body. */
export interface Stmt {
  kind: "stmt";
  /** "feature" (`[name is] type(...)`), "generate", "edit", "delete", "section" (`intent:` / `overrides:`), "text" (a quoted string in intent), "coords", "entry" (`key: value`, in the `world:` section; the key in `name`, the value in `text`) */
  form: "feature" | "generate" | "edit" | "delete" | "section" | "text" | "coords" | "entry";
  name?: string;          // feature name, or reference for edit/delete
  type?: string;          // feature type, or section keyword
  attrs: Attr[];
  hasParens: boolean;     // `type()` vs bare `intent:`
  multiline: boolean;     // attributes written one per line
  text?: string;          // for "text" and "coords": the raw line content
  children: Node[];       // indented block after ':'
  comment?: string;       // trailing comment (with '#')
  pos: Pos;
}
export interface Comment { kind: "comment"; text: string; indent: number; pos: Pos; }
export interface Blank { kind: "blank"; }
export type Node = Stmt | Comment | Blank;

export interface ZyxmDoc { front: FrontItem[] | null; body: Node[]; }

export interface Problem { line: number; col: number; severity: "error" | "warning"; code: string; message: string; suggestion?: string; }

export const LEVELS = ["world", "region", "city", "district"] as const;
