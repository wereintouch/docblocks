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

export { columnIdsOf };
