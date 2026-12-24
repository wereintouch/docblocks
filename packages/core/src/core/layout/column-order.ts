import * as Y from "yjs";

import { columnRemovalOf } from "./column-removals";

/** A move can reinsert a removed ID concurrently; the removal wins until undone. */
function columnIdsOf(order: unknown): string[] {
  if (!(order instanceof Y.Array)) return [];
  const table = order._item?.parent;
  const tableId = table instanceof Y.Map ? table._item?.parentSub : null;
  const ids = new Set<string>();
  for (const id of order.toArray() as unknown[]) {
    if (typeof id !== "string") continue;
    if (typeof tableId === "string" && order.doc !== null && columnRemovalOf(order.doc, tableId, id) !== null) continue;
    ids.add(id);
  }
  return [...ids];
}

/** Last-column conversion retains the shared order. A concurrent insert
 * into that order keeps the block a table without a repair transaction. */
function effectiveBlockType(block: Y.Map<unknown>): unknown {
  const type = block.get("type");
  if (type !== "paragraph" && typeof block.get("content") !== "string") return type;
  return columnIdsOf(block.get("columnOrder")).length ? "table" : type;
}

export { columnIdsOf, effectiveBlockType };
