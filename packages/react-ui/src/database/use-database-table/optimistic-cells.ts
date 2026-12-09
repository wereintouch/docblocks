import type { DatabaseTableRow, RowOpsContext } from "./models";

interface CellPatch {
  rowId: string;
  cells: Record<string, unknown>;
}

interface WriteReceipt {
  seq?: number;
}

interface CellEdit {
  write: WriteReceipt;
  value: unknown;
}

interface CellHistory {
  base: unknown;
  baseSeq?: number;
  edits: readonly CellEdit[];
}

// Track edits on the row version they changed, not on its ID. A fresh snapshot
// has no local history, and a pending row keeps its history until replaced.
// Entries are immutable and are attached only to newly created row objects.
const editsByRow = new WeakMap<DatabaseTableRow, ReadonlyMap<string, CellHistory>>();

function applyOptimisticCells(
  { setRows, setPendingRow }: Pick<RowOpsContext, "setRows" | "setPendingRow">,
  patches: readonly CellPatch[]
): (committedSeq?: number) => void {
  const write: WriteReceipt = {};
  const byId = new Map<string, Record<string, unknown>>();
  for (const { rowId, cells } of patches) {
    if (Object.keys(cells).length > 0) byId.set(rowId, { ...byId.get(rowId), ...cells });
  }
  if (byId.size === 0) return () => undefined;

  const changeRows = (change: (row: DatabaseTableRow, patch: Record<string, unknown>) => DatabaseTableRow) => {
    const apply = (row: DatabaseTableRow) => {
      const patch = byId.get(row.rowId);
      return patch === undefined ? row : change(row, patch);
    };
    setRows((rows) => rows.map(apply));
    setPendingRow((row) => (row === null ? row : apply(row)));
  };

  changeRows((row, patch) => {
    const history = new Map(editsByRow.get(row));
    for (const [key, value] of Object.entries(patch)) {
      const previous = history.get(key);
      const base = previous ? previous.base : Object.hasOwn(row.cells, key) ? row.cells[key] : undefined;
      history.set(key, { base, baseSeq: previous?.baseSeq, edits: [...(previous?.edits ?? []), { write, value }] });
    }
    const next = { ...row, cells: { ...row.cells, ...patch } };
    editsByRow.set(next, history);
    return next;
  });

  return (committedSeq) => {
    write.seq = committedSeq;
    changeRows((row, patch) => {
      const current = editsByRow.get(row);
      if (current === undefined) return row;
      const history = new Map(current);
      const cells = { ...row.cells };
      let changed = false;
      for (const key of Object.keys(patch)) {
        const cell = current.get(key);
        if (cell === undefined) continue;
        const index = cell.edits.findIndex((entry) => entry.write === write);
        if (index === -1) continue;
        changed = true;
        // A receipt makes that value the rollback base. Older edits can no
        // longer restore this cell; newer pending edits still mask the base.
        const base = committedSeq === undefined ? cell.base : cell.edits[index]!.value;
        const edits =
          committedSeq === undefined
            ? cell.edits.filter((entry) => entry.write !== write)
            : cell.edits.slice(index + 1);
        if (edits.length === 0) history.delete(key);
        else history.set(key, { base, baseSeq: committedSeq ?? cell.baseSeq, edits });
        const last = edits.at(-1);
        const value = last === undefined ? base : last.value;
        if (value === undefined) delete cells[key];
        else Object.defineProperty(cells, key, { value, enumerable: true, writable: true, configurable: true });
      }
      if (!changed) return row;
      const next = { ...row, cells };
      if (history.size > 0) editsByRow.set(next, history);
      return next;
    });
  };
}

// Capture the cells and any pending predecessors at write time. Undo resolves
// those predecessors by their receipts, even if a snapshot has replaced the row.
function captureCellUndo(
  { rowsRef, pendingRowRef }: Pick<RowOpsContext, "rowsRef" | "pendingRowRef">,
  patches: readonly CellPatch[]
): (committedSeq: number) => CellPatch[] {
  const rows = new Map(rowsRef.current.map((row) => [row.rowId, row]));
  const pending = pendingRowRef.current;
  if (pending !== null && !rows.has(pending.rowId)) rows.set(pending.rowId, pending);
  const sources = patches.flatMap(({ rowId, cells }) => {
    const row = rows.get(rowId);
    const keys = Object.keys(cells);
    return row === undefined || keys.length === 0 ? [] : [{ row, keys, history: editsByRow.get(row) }];
  });
  // Resolve once, so a later redo/undo cycle uses the same inverse.
  let restore: CellPatch[] | undefined;
  return (committedSeq) =>
    (restore ??= sources.map(({ row, keys, history }) => {
      const cells = Object.create(null) as Record<string, unknown>;
      for (const key of keys) {
        const cell = history?.get(key);
        let value = cell === undefined ? (Object.hasOwn(row.cells, key) ? row.cells[key] : undefined) : cell.base;
        let latest = cell?.baseSeq ?? -1;
        for (const edit of cell?.edits ?? []) {
          const seq = edit.write.seq;
          if (seq !== undefined && seq > latest && seq < committedSeq) {
            value = edit.value;
            latest = seq;
          }
        }
        // The inverse clears keys that were absent before the write.
        cells[key] = value ?? null;
      }
      return { rowId: row.rowId, cells };
    }));
}

export { applyOptimisticCells, captureCellUndo };
