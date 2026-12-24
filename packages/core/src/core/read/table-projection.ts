import type * as Y from "yjs";

import { effectiveAttr } from "../commands/legacy-attrs";
import { effectiveBlockType } from "../layout/column-order";
import { columnRemovalOf } from "../layout/column-removals";
import { hiddenParagraph } from "../layout/converted-paragraph";
import { blockOwnerId, ownedChildIds, rawBlockMap, rawChildOrder } from "../layout/owned-children";

function cellColumnBinding(cell: Y.Map<unknown>): string | null {
  const column = effectiveAttr(cell, "columnId");
  return typeof column === "string" && column !== "" ? column : null;
}

/** A converted table retains the row sequence so undo can reattach concurrent rows. */
function isConvertedTableRow(ydoc: Y.Doc, id: string, row: Y.Map<unknown>, tableId: string): boolean {
  const table = rawBlockMap(ydoc, tableId);
  if (table === null || effectiveBlockType(table) === "table") return false;
  const cells = ownedChildIds(ydoc, id, row);
  if (cells.length === 0) return table.has("columnOrder") && rawChildOrder(ydoc, tableId, table).includes(id);
  let converted = false;
  for (const cellId of cells) {
    const cell = rawBlockMap(ydoc, cellId);
    if (cell === null || cell.get("type") !== "table-cell") return false;
    const column = cellColumnBinding(cell);
    const removal = column === null ? null : columnRemovalOf(ydoc, tableId, column);
    if (removal === null) return false;
    converted ||= removal === "converted";
  }
  return converted && rawChildOrder(ydoc, tableId, table).includes(id);
}

function isRemovedColumnCell(ydoc: Y.Doc, id: string, cell: Y.Map<unknown>, rowId: string): boolean {
  const row = rawBlockMap(ydoc, rowId);
  if (row === null || row.get("type") !== "table-row") return false;
  const tableId = blockOwnerId(row);
  const column = cellColumnBinding(cell);
  if (tableId === null || column === null || columnRemovalOf(ydoc, tableId, column) === null) return false;
  const table = rawBlockMap(ydoc, tableId);
  return (
    table !== null &&
    effectiveBlockType(table) === "table" &&
    rawChildOrder(ydoc, tableId, table).includes(rowId) &&
    rawChildOrder(ydoc, rowId, row).includes(id)
  );
}

/** Only explicit deletion provenance hides a block. Unrecognized column IDs remain visible to validation. */
function isProjectedOut(ydoc: Y.Doc, id: string, block: Y.Map<unknown>): boolean {
  if (hiddenParagraph(ydoc, id)) return true;
  const chain = new Map<string, Y.Map<unknown>>();
  let currentId = id;
  let current: Y.Map<unknown> | null = block;
  while (current !== null && !chain.has(currentId)) {
    const parentId = blockOwnerId(current);
    if (parentId === null) return false;
    const type = current.get("type");
    if (
      (type === "table-cell" && isRemovedColumnCell(ydoc, currentId, current, parentId)) ||
      (type === "table-row" && isConvertedTableRow(ydoc, currentId, current, parentId))
    ) {
      let parent = current;
      let ownerId = currentId;
      for (const [childId, child] of [...chain].reverse()) {
        if (!rawChildOrder(ydoc, ownerId, parent).includes(childId)) return false;
        parent = child;
        ownerId = childId;
      }
      return true;
    }
    chain.set(currentId, current);
    currentId = parentId;
    current = rawBlockMap(ydoc, currentId);
  }
  return false;
}

function visibleBlockMap(ydoc: Y.Doc, id: string): Y.Map<unknown> | null {
  const block = rawBlockMap(ydoc, id);
  return block !== null && !isProjectedOut(ydoc, id, block) ? block : null;
}

export { cellColumnBinding, visibleBlockMap };
