import { SNAPSHOT_SCHEMA_VERSION, readSnapshotTable } from "../bridge-snapshot";
import type { Snapshot, SnapshotInput } from "../bridge-snapshot";
import type { MemoryRow, MemoryTable } from "./models";
import { liveRows, nowInstant, rowWireOf } from "./rows";
import { clone } from "./utils";

/** Capture all live tables in one turn, including hidden enum catalogs. Trash and event streams are session-local. */
function captureSnapshot(tables: ReadonlyMap<string, MemoryTable>): Snapshot {
  return {
    tables: Array.from(tables.values(), (table) => {
      const columns = clone(table.columns);
      const liveIds = new Set(columns.map((column) => column.id));
      // The computed column's stand is derived (never stored): the
      // snapshot keeps only the stored cells, no computed value / error.
      const computedIds = new Set(columns.filter((column) => column.formula !== undefined).map((column) => column.id));
      const rows = liveRows(table).map((row) => {
        const wire = rowWireOf(table, row);
        for (const id of Object.keys(wire.cells)) {
          if (!liveIds.has(id) || computedIds.has(id)) delete wire.cells[id];
        }
        if (wire.cellErrors !== undefined) delete wire.cellErrors;
        return wire;
      });
      return {
        id: table.id,
        name: table.name,
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        ...(table.system ? { system: true } : {}),
        columns,
        rows,
        nextRowSeq: table.nextRowSeq,
        nextColumnSeq: table.nextColumnSeq,
        revisionCounter: table.revisionCounter,
        revision: table.revision,
        schemaRevision: table.schemaRevision,
      };
    }),
  };
}

function sequenceOf(id: string, prefix: string): number {
  const sequence = id.startsWith(prefix) ? Number(id.slice(prefix.length)) : NaN;
  if (!Number.isSafeInteger(sequence) || sequence <= 0 || id !== `${prefix}${sequence}`) {
    throw new Error("Invalid saved table identifier or revision.");
  }
  return sequence;
}

function restoreTable(input: unknown): MemoryTable {
  const saved = readSnapshotTable(input);
  if (!saved) throw new Error("Invalid saved table.");
  let nextColumnSeq = saved.nextColumnSeq ?? 0;
  let nextRowSeq = saved.nextRowSeq ?? 0;
  let revisionCounter = saved.revisionCounter ?? 0;
  const columns = clone(saved.columns);
  const ids = new Set<string>();
  for (const column of columns) {
    if (ids.has(column.id)) throw new Error("Duplicate saved column.");
    ids.add(column.id);
    nextColumnSeq = Math.max(nextColumnSeq, sequenceOf(column.id, `c-${saved.id}-`));
    if (column.revision !== "") revisionCounter = Math.max(revisionCounter, sequenceOf(column.revision, "rev-"));
  }
  const columnIds = new Set(ids);
  // The computed column's stand is derived (never stored): a legacy
  // snapshot's computed cell (or error) is dropped on the restore.
  const computedIds = new Set(columns.filter((column) => column.formula !== undefined).map((column) => column.id));
  const now = nowInstant();
  const rows = saved.rows.map((row) => {
    if (ids.has(row.id)) throw new Error("Duplicate saved row.");
    ids.add(row.id);
    nextRowSeq = Math.max(nextRowSeq, sequenceOf(row.id, `r-${saved.id}-`));
    if (row.revision !== "") revisionCounter = Math.max(revisionCounter, sequenceOf(row.revision, "rev-"));
    const restored: MemoryRow = {
      ...row,
      cells: Object.fromEntries(
        Object.entries(clone(row.cells)).filter(([id]) => columnIds.has(id) && !computedIds.has(id))
      ),
      createdAt: row.createdAt ?? now,
      updatedAt: row.updatedAt ?? now,
      deletedAt: null,
      deletedRevision: null,
    };
    delete (restored as { cellErrors?: unknown }).cellErrors;
    return restored;
  });
  for (const value of [saved.revision, saved.schemaRevision]) {
    if (value !== undefined) revisionCounter = Math.max(revisionCounter, sequenceOf(value, "rev-"));
  }
  // Older snapshots used empty revision placeholders. Allocate them above all retained revisions.
  for (const column of columns) if (!column.revision) column.revision = `rev-${++revisionCounter}`;
  for (const row of rows) if (!row.revision) row.revision = `rev-${++revisionCounter}`;
  const revision = saved.revision ?? `rev-${++revisionCounter}`;
  const schemaRevision = saved.schemaRevision ?? `rev-${++revisionCounter}`;
  return {
    id: saved.id,
    name: saved.name,
    system: saved.system === true,
    columns,
    rows,
    revision,
    schemaRevision,
    revisionCounter,
    nextColumnSeq,
    nextRowSeq,
    detachedColumns: [],
    headSeq: 0,
    envelopes: [],
  };
}

/** Reference IDs are data, not create commands: mutually referencing tables can be restored together. */
function restoreTables(snapshot: SnapshotInput, onRestoreError?: () => void): Map<string, MemoryTable> {
  const tables = new Map<string, MemoryTable>();
  for (const saved of snapshot.tables) {
    try {
      const table = restoreTable(saved);
      if (tables.has(table.id)) throw new Error("Duplicate saved table.");
      tables.set(table.id, table);
    } catch (error) {
      if (onRestoreError === undefined) throw error;
      onRestoreError();
    }
  }
  return tables;
}

export { captureSnapshot, restoreTables };
