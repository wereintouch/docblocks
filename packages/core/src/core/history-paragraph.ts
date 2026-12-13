import * as Y from "yjs";

import { columnRemovalsOf } from "./layout/column-removals";
import { paragraphSource } from "./layout/converted-paragraph";

/** Undoing a conversion normally deletes its provisional text block. A peer
 * can already have edited that block. Keep its map, text identity and order
 * slot, while still undoing the conversion and the author's own characters. */
function undoWithParagraphs(transaction: Y.Transaction, manager: Y.UndoManager) {
  const doc = transaction.doc;
  const step = manager.undoStack.at(-1);
  if (!step || !columnRemovalsOf(doc).size) return manager.undo();
  const blocks = doc.getMap("blocks");
  const keep = new Set<string>();
  const containers = new Set<unknown>();
  Y.iterateDeletedStructs(transaction, step.insertions, (item) => {
    if (!(item instanceof Y.Item) || item.parent !== blocks || !item.parentSub) return;
    const id = item.parentSub;
    if (!paragraphSource(doc, id)) return;
    const block = blocks.get(id);
    if (!(block instanceof Y.Map) || block._item !== item) return;
    const text = block.get("content");
    if (!(text instanceof Y.Text)) return;
    for (let part = text._start; part; part = part.right) {
      if (part.deleted || !part.countable || Y.isDeleted(step.insertions, part.id)) continue;
      keep.add(id);
      containers.add(block);
      const attrs = block.get("attrs");
      if (attrs instanceof Y.Map) containers.add(attrs);
      break;
    }
  });
  if (!keep.size) return manager.undo();
  const previous = manager.deleteFilter;
  manager.deleteFilter = (item) => {
    if (containers.has(item.parent)) return false;
    if (item.parent === blocks && item.parentSub && keep.has(item.parentSub)) return false;
    if (item.parent instanceof Y.Array && item.length === 1) {
      const id: unknown = item.content.getContent()[0];
      if (typeof id === "string" && keep.has(id)) return false;
    }
    return previous(item);
  };
  try {
    return manager.undo();
  } finally {
    manager.deleteFilter = previous;
  }
}

export { undoWithParagraphs };
