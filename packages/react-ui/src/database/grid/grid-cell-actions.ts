import type { BridgeColumn } from "../bridge";
import type { UseDatabaseTable } from "../use-database-table";

/** Clears every selected cell in one bridge batch and one history entry;
 *  the system columns' cells stand read-only (the bridge owns their
 *  values) and take no write. */
function clearGridCells(selectedCells: Set<string>, data: UseDatabaseTable, columns: BridgeColumn[]): Promise<void> {
  const byRow = new Map<string, Record<string, unknown>>();
  const writable = new Set(columns.filter((column) => column.system === undefined).map((column) => column.id));
  selectedCells.forEach((key) => {
    const [rowId, colId] = key.split("\u0000");
    if (rowId === undefined || colId === undefined) return;
    if (!writable.has(colId)) return;
    // Column ids are data; a null-prototype record keeps every id an own entry.
    const cells = byRow.get(rowId) ?? Object.create(null);
    cells[colId] = null;
    byRow.set(rowId, cells);
  });
  return data.updateRows([...byRow.entries()].map(([rowId, cells]) => ({ rowId, cells })));
}

/** Returns the selected row ids once, in the selection's row-major order. */
function selectedGridRowIds(selectedCells: Set<string>): string[] {
  const ids = new Set<string>();
  selectedCells.forEach((key) => {
    const [rowId] = key.split("\u0000");
    if (rowId !== undefined) ids.add(rowId);
  });
  return [...ids];
}

export { clearGridCells, selectedGridRowIds };
