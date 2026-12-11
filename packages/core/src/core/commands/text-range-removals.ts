import type * as Y from "yjs";

import { InvalidOperationError, UnknownBlockError } from "../errors";
import { readChildren } from "../read";
import { blockTypeOf, childrenOf, findParent, getBlockMap, indentOfBlock, isPageSequence, readCols } from "./structure";

/** Checks direct removals in execution order; cascaded blocks are not removed again. */
function assertTextRangeRemovals(ydoc: Y.Doc, ids: readonly string[]): void {
  const removed = new Set<string>();
  const childLists = new Map<string, string[]>();
  const children = (id: string): string[] => {
    const cached = childLists.get(id);
    if (cached !== undefined) return cached;
    const childIds = readChildren(ydoc, id);
    childLists.set(id, childIds);
    return childIds;
  };

  for (const id of ids) {
    if (removed.has(id) || getBlockMap(ydoc, id) === null) continue;
    const type = blockTypeOf(ydoc, id);
    if (type === null) throw new UnknownBlockError(`Unknown block "${id}".`);
    if (type === "root") throw new InvalidOperationError("The root block cannot be removed.");
    const parentId = findParent(ydoc, id);
    const stack = [id];

    if (parentId !== null && !removed.has(parentId)) {
      if (type === "table-cell" && childrenOf(ydoc, parentId) !== null) {
        const tableId = findParent(ydoc, parentId);
        const cols = tableId !== null && !removed.has(tableId) ? readCols(ydoc, tableId) : null;
        const cellCount = children(parentId).filter((child) => !removed.has(child)).length;
        if (cols !== null && cellCount === cols) {
          throw new InvalidOperationError(
            `Row "${parentId}" has ${cellCount} of ${cols} cells; a full row cannot drop a cell.`
          );
        }
      }
      // A page block also removes its deeper-indented siblings and their subtrees.
      if (isPageSequence(ydoc, parentId)) {
        const siblings = children(parentId);
        const start = siblings.indexOf(id);
        const indent = indentOfBlock(ydoc, id);
        for (let i = start + 1; start !== -1 && i < siblings.length; i++) {
          const sibling = siblings[i]!;
          if (removed.has(sibling) || findParent(ydoc, sibling) !== parentId) continue;
          if (indentOfBlock(ydoc, sibling) <= indent) break;
          stack.push(sibling);
        }
      }
    }

    while (stack.length > 0) {
      const current = stack.pop()!;
      if (removed.has(current)) continue;
      removed.add(current);
      for (const child of children(current)) {
        if (!removed.has(child) && findParent(ydoc, child) === current) stack.push(child);
      }
    }
  }
}

export { assertTextRangeRemovals };
