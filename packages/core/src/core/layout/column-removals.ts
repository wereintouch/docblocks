import type * as Y from "yjs";

const COLUMN_REMOVALS = "tableColumnRemovals";

function columnRemovalsOf(ydoc: Y.Doc): Y.Map<unknown> {
  return ydoc.getMap(COLUMN_REMOVALS);
}

function removalKey(tableId: string, columnId: string): string {
  return JSON.stringify([tableId, columnId]);
}

function parseColumnRemovalKey(key: string): [string, string] | null {
  try {
    const pair: unknown = JSON.parse(key);
    if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && typeof pair[1] === "string") {
      return [pair[0], pair[1]];
    }
  } catch {
    return null; // Non-tuple keys in an untrusted update carry no provenance.
  }
  return null;
}

/** Individual markers merge across peers and participate in the removal's undo step. */
function recordColumnRemoval(ydoc: Y.Doc, tableId: string, columnId: string, converted: boolean): void {
  columnRemovalsOf(ydoc).set(removalKey(tableId, columnId), converted ? "converted" : "removed");
}

function columnRemovalOf(ydoc: Y.Doc, tableId: string, columnId: string): "removed" | "converted" | null {
  const value = columnRemovalsOf(ydoc).get(removalKey(tableId, columnId));
  return value === "removed" || value === "converted" ? value : null;
}

/** Provenance belongs to the removed table, not a future block reusing its ID. */
function clearColumnRemovals(ydoc: Y.Doc, tableIds: ReadonlySet<string>): void {
  if (tableIds.size === 0) return;
  const removals = columnRemovalsOf(ydoc);
  for (const key of removals.keys()) {
    const pair = parseColumnRemovalKey(key);
    if (pair !== null && tableIds.has(pair[0])) removals.delete(key);
  }
}

export { clearColumnRemovals, columnRemovalOf, columnRemovalsOf, parseColumnRemovalKey, recordColumnRemoval };
