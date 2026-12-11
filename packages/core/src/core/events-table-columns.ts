import type * as Y from "yjs";

import { columnRemovalsOf, parseColumnRemovalKey } from "./layout/column-removals";
import { collectOwnedSubtree, ownedChildIds, rawBlockMap } from "./layout/owned-children";
import { cellColumnBinding } from "./read/table-projection";

/** Invalidate projected snapshots only in tables whose removal markers changed. */
function attachColumnRemovalChanges(ydoc: Y.Doc, report: (id: string) => void): () => void {
  const removals = columnRemovalsOf(ydoc);
  const observe = (event: Y.YMapEvent<unknown>): void => {
    const affected = new Map<string, Map<string, boolean>>();
    event.keys.forEach(({ oldValue }, key) => {
      const pair = parseColumnRemovalKey(key);
      if (pair === null) return;
      const next = removals.get(key);
      if (next === oldValue) return;
      const [tableId, columnId] = pair;
      const columns = affected.get(tableId) ?? new Map<string, boolean>();
      columns.set(columnId, next === "converted" || oldValue === "converted");
      affected.set(tableId, columns);
    });
    for (const [tableId, columns] of affected) {
      const table = rawBlockMap(ydoc, tableId);
      if (table === null) continue;
      report(tableId);
      for (const rowId of ownedChildIds(ydoc, tableId, table)) {
        const row = rawBlockMap(ydoc, rowId);
        if (row === null || row.get("type") !== "table-row") continue;
        const matchIds: string[] = [];
        let converted = false;
        for (const cellId of ownedChildIds(ydoc, rowId, row)) {
          const cell = rawBlockMap(ydoc, cellId);
          if (cell === null || cell.get("type") !== "table-cell") continue;
          const column = cellColumnBinding(cell);
          if (column === null || !columns.has(column)) continue;
          matchIds.push(cellId);
          converted ||= columns.get(column) === true;
        }
        if (matchIds.length === 0) continue;
        report(rowId);
        for (const id of collectOwnedSubtree(ydoc, converted ? [rowId] : matchIds)) report(id);
      }
    }
  };
  removals.observe(observe);
  return () => removals.unobserve(observe);
}

export { attachColumnRemovalChanges };
