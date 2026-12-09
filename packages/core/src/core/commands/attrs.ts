/**
 * The document title / avatar write commands: setTitle, setAvatar. A command
 * validates first and then mutates in one transaction with the local origin.
 * The block-attr commands (the updateBlock / removeBlockAttr family) stand in
 * ./block-attrs; the document-attribute commands (the setAttribute /
 * removeAttribute family) stand in attrs-attributes — both are re-exported
 * from this entry.
 */
import * as Y from "yjs";

import { localTransact } from "../layout";

/** Replaces the whole document title. */
function setTitle(ydoc: Y.Doc, text: string): void {
  localTransact(ydoc, () => {
    const meta = ydoc.getMap("meta");
    const title = meta.get("title");
    if (title instanceof Y.Text) {
      title.delete(0, title.length);
      title.insert(0, text);
    } else {
      meta.set("title", new Y.Text(text));
    }
  });
}

/**
 * Sets the document's avatar (a short string / a few emoji). `null` and the
 * empty string clear it (the field stands off). A set of the current value
 * is the no-op stand (no write, no undo step, no wire update).
 */
function setAvatar(ydoc: Y.Doc, avatar: string | null): void {
  const next = avatar === null ? "" : avatar;
  const meta = ydoc.getMap("meta");
  const current = meta.get("avatar");
  const currentValue = typeof current === "string" ? current : "";
  if (currentValue === next) return;
  localTransact(ydoc, () => {
    if (next === "") {
      meta.delete("avatar");
    } else {
      meta.set("avatar", next);
    }
  });
}

export {
  assertAttributeKey,
  assertAttributeValue,
  removeAttribute,
  renameAttribute,
  reorderAttributes,
  setAttribute,
} from "./attrs-attributes";
export { removeBlockAttr, updateBlock } from "./block-attrs";
export { setAvatar, setTitle };
