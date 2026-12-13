import * as Y from "yjs";

import { effectiveBlockType } from "./column-order";
import { columnRemovalsOf } from "./column-removals";
import { rawBlockMap } from "./owned-children";

/** A conversion owns one text buffer. While the column order is empty
 * the original ID addresses it. If a column survives, the same buffer
 * belongs to a separate, editable paragraph alongside the table. The
 * one-element keys are disjoint from [tableId, columnId] tombstones. */
function linkParagraph(ydoc: Y.Doc, tableId: string, paragraphId: string): void {
  columnRemovalsOf(ydoc).set(JSON.stringify([paragraphId]), tableId);
}

function paragraphSource(ydoc: Y.Doc, id: string): string | undefined {
  const map = columnRemovalsOf(ydoc);
  if (!map.size) return undefined;
  const value = map.get(JSON.stringify([id]));
  return typeof value === "string" ? value : undefined;
}

function paragraphIdOf(block: Y.Map<unknown>): string | undefined {
  const ref = block.get("content");
  return typeof ref === "string" && block.has("columnOrder") ? ref : undefined;
}

/** Text and attributes share the same owner across a split. The original
 * block still owns the ordered rows, width map and placement. */
function bodyOf(ydoc: Y.Doc, block: Y.Map<unknown>): Y.Map<unknown> {
  const id = paragraphIdOf(block);
  if (!id || effectiveBlockType(block) === "table" || paragraphSource(ydoc, id) !== block._item?.parentSub)
    return block;
  return rawBlockMap(ydoc, id) ?? block;
}

function contentOf(ydoc: Y.Doc, block: Y.Map<unknown>): unknown {
  return bodyOf(ydoc, block).get("content");
}

/** Explicit formatting or clearing text preserves even an empty paragraph. */
function markParagraphUsed(ydoc: Y.Doc, block: unknown): void {
  const id = block instanceof Y.Map ? block._item?.parentSub : null;
  if (typeof id !== "string" || !paragraphSource(ydoc, id)) return;
  const map = columnRemovalsOf(ydoc);
  const key = JSON.stringify([id, true]);
  if (!map.has(key)) map.set(key, true);
}

function hiddenParagraph(ydoc: Y.Doc, id: string): boolean {
  const source = paragraphSource(ydoc, id);
  if (!source) return false;
  const block = rawBlockMap(ydoc, source);
  if (block && paragraphIdOf(block) === id && effectiveBlockType(block) !== "table") return true;
  const draft = rawBlockMap(ydoc, id);
  if (!draft || draft.get("type") !== "paragraph") return false;
  const text = draft.get("content");
  if (text instanceof Y.Text && text.length > 0) return false;
  const attrs = draft.get("attrs");
  if (attrs instanceof Y.Map && (attrs.size > 1 || (attrs.size === 1 && !attrs.has("indent")))) return false;
  return !columnRemovalsOf(ydoc).has(JSON.stringify([id, true]));
}

function visibleOrder(ydoc: Y.Doc, order: Y.Array<string>): string[] {
  const ids = order.toArray();
  return columnRemovalsOf(ydoc).size ? ids.filter((id) => !hiddenParagraph(ydoc, id)) : ids;
}

/** Resolve a visible insertion boundary without rewriting hidden order entries. */
function rawIndex(ydoc: Y.Doc, order: Y.Array<string>, position: number): number {
  if (!columnRemovalsOf(ydoc).size) return position;
  const ids = order.toArray();
  let visible = 0;
  for (const [index, id] of ids.entries()) {
    if (hiddenParagraph(ydoc, id)) continue;
    if (visible++ === position) return index;
  }
  return ids.length;
}

function unlinkParagraph(ydoc: Y.Doc, id: string): void {
  if (!paragraphSource(ydoc, id)) return;
  const map = columnRemovalsOf(ydoc);
  map.delete(JSON.stringify([id]));
  map.delete(JSON.stringify([id, true]));
}

export {
  bodyOf,
  contentOf,
  hiddenParagraph,
  linkParagraph,
  markParagraphUsed,
  paragraphIdOf,
  paragraphSource,
  rawIndex,
  unlinkParagraph,
  visibleOrder,
};
