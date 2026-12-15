/**
 * The ref-table data provider for the grid: one page of the ref table's
 * rows + the row displays (`resolveRowDisplay` — the join stands in the
 * consumer backend) + the option colors (the reference's declared
 * `colorColumnId`; the legacy `color` column's name stands the fallback
 * over an undeclared catalog — the enum's option's chip color; the absent
 * column / value stands none).
 * The enum columns read the option labels from it (the option's row id
 * stands the value, the display stands the label), the row-link columns
 * read the display text over the row ids (the column's declared
 * `refDisplayColumn`, else the bridge's default resolution). The data
 * refreshes on the ref table's live events (the subscription opens over
 * the snapshot's R — an envelope stands the refresh; a reset signal stands
 * the re-snapshot + the re-subscription) — per-entry coalesced: an event
 * over a running load stands the pending re-run, not a parallel load. A
 * broken classic ref table falls back to empty data. A projected catalog
 * remains unavailable until its own subscription confirms the projection.
 */
import { useEffect, useMemo, useState } from "react";

import { ENUM_OPTION_COLOR_COLUMN, isBridgeError } from "../bridge";
import type { BridgeColumn, Column, DatabaseBridge, DatabaseProjection, RowWire } from "../bridge";
import { columnToGrid } from "../use-database-table";
import { subscribeRefTable } from "./ref-subscription";

/** Bounds full catalog reads under repeated cursor expiry. */
const REF_LOAD_ATTEMPTS = 3;

/** One page set of a ref table (the rows of every page + the schema's
 *  first snapshot + the last page's `R`). */
interface FullPages {
  rows: RowWire[];
  asOfSeq: number;
  columns: Column[];
}

/** Reads the complete catalog or rejects; an incomplete set cannot drive a catalog diff. */
async function loadFullPages(bridge: DatabaseBridge, tableId: string, signal?: AbortSignal): Promise<FullPages> {
  for (let retries = REF_LOAD_ATTEMPTS - 1; ; retries -= 1) {
    signal?.throwIfAborted();
    const snapshot = await bridge.snapshotTable(tableId, {});
    signal?.throwIfAborted();
    const rows = [...snapshot.page.rows];
    const columns = snapshot.columns;
    let cursor = snapshot.page.nextCursor;
    let asOfSeq = snapshot.page.asOfSeq;
    let queryFingerprint = snapshot.page.queryFingerprint;
    while (cursor !== null) {
      try {
        const page = await bridge.queryNextPage(tableId, {
          cursor,
          asOfSeq,
          queryFingerprint,
        });
        signal?.throwIfAborted();
        for (const row of page.rows) rows.push(row);
        cursor = page.nextCursor;
        asOfSeq = page.asOfSeq;
        queryFingerprint = page.queryFingerprint;
      } catch (pageError) {
        // Restart from a fresh snapshot after cursor expiry.
        if (retries > 0 && isBridgeError(pageError) && pageError.code === "cursor_expired") break;
        throw pageError;
      }
    }
    if (cursor === null) return { rows, asOfSeq, columns };
  }
}

/** Ordered reference rows, display labels and option colors. `loading`
 *  marks catalogs whose choices must not be used, including unconfirmed
 *  projected catalogs. Classic read failures retain the raw ID fallback. */
interface RefTableData {
  /** Target data is available only for the lifetime of the confirmed reference catalog. */
  target?: { columns: BridgeColumn[]; rows: ReadonlyMap<string, RowWire> };
  rowIds: string[];
  displays: Record<string, string>;
  colors: Record<string, string>;
  loading?: boolean;
  /** Keep pickers blocked but show the stored row ID instead of a permanent skeleton. */
  denied?: boolean;
  /** Revoked synchronously when the projected catalog can no longer authorize edits. */
  approval?: AbortSignal;
}

const EMPTY_REF_TABLE: RefTableData = { rowIds: [], displays: {}, colors: {} };
/** Unavailable catalogs use the picker placeholder, not the editable empty catalog. */
const LOADING_REF_TABLE: RefTableData = { ...EMPTY_REF_TABLE, loading: true };
const DENIED_REF_TABLE: RefTableData = { ...LOADING_REF_TABLE, denied: true };
/** The ref entry (the table + the column's declared display / color
 *  columns — the reference's `displayColumnId` / `colorColumnId`; an
 *  absent display stands the bridge's default resolution, an absent color
 *  stands the legacy `name` / `color` catalog convention). */
interface RefTableEntry {
  tableId: string;
  displayColumn?: string;
  colorColumn?: string;
}
/** The ref-table data keyed by the entry's key (`refEntryKey`). */
type RefTableDataMap = Record<string, RefTableData>;

/** The ref entry of a column's reference (undefined = the column stands no
 *  reference). */
function refEntryOf(column: BridgeColumn): RefTableEntry | undefined {
  if (column.refTableId === undefined) return undefined;
  return {
    tableId: column.refTableId,
    displayColumn: column.refDisplayColumn,
    colorColumn: column.refColorColumn,
  };
}

/** The entry's map key (the table + the declared display / color columns —
 *  two columns over one table with different displays stand distinct
 *  entries). */
function refEntryKey(entry: RefTableEntry): string {
  return `${entry.tableId}\u0000${entry.displayColumn ?? ""}\u0000${entry.colorColumn ?? ""}`;
}

async function readRefCatalog(
  bridge: DatabaseBridge,
  entry: RefTableEntry,
  signal: AbortSignal
): Promise<RefTableData> {
  const { tableId, displayColumn, colorColumn } = entry;
  const { rows, columns } = await loadFullPages(bridge, tableId, signal);
  signal.throwIfAborted();
  const rowIds = rows.map((row) => row.id);
  const rawDisplays = await bridge.resolveRowDisplay(tableId, {
    rowIds,
    ...(displayColumn ? { displayColumn } : {}),
  });
  signal.throwIfAborted();
  // Row IDs are consumer data, including keys such as `__proto__`.
  const displays: Record<string, string> = Object.create(null);
  for (const [rowId, display] of Object.entries(rawDisplays)) {
    if (display !== null) displays[rowId] = display;
  }
  const colorColumnId = colorColumn || columns.find((column) => column.name === ENUM_OPTION_COLOR_COLUMN)?.id;
  const colors: Record<string, string> = Object.create(null);
  for (const row of rows) {
    const color = colorColumnId !== undefined ? row.cells[colorColumnId] : undefined;
    if (typeof color === "string" && color !== "") colors[row.id] = color;
  }
  const target = {
    columns: columns.map((column) => columnToGrid(column)),
    rows: new Map(rows.map((row) => [row.id, row])),
  };
  return { rowIds, displays, colors, target };
}

/** Loads distinct reference catalogs and keeps each current over its own subscription. */
function useRefTables(
  bridge: DatabaseBridge,
  entries: RefTableEntry[],
  expectedProjection?: DatabaseProjection
): RefTableDataMap {
  // The entry set uses a different delimiter from the fields of each entry.
  const key = entries.map(refEntryKey).sort().join("\u0001");
  const projected = expectedProjection !== undefined;
  const revision = expectedProjection?.revision;
  const scalarProfile = expectedProjection?.scalarProfile;
  const source = useMemo(
    () => ({ bridge, key, projection: projected ? { revision: revision!, scalarProfile: scalarProfile! } : undefined }),
    [bridge, key, projected, revision, scalarProfile]
  );
  const [data, setData] = useState<{ source: typeof source; values: RefTableDataMap }>();

  useEffect(() => {
    if (source.key === "") {
      setData(undefined);
      return;
    }
    const loaded = new Map<string, RefTableData>();
    const stops = source.key.split("\u0001").map((entryKey) => {
      const [tableId, displayColumn, colorColumn] = entryKey.split("\u0000");
      const entry = { tableId: tableId!, displayColumn, colorColumn };
      const publish = () => setData({ source, values: Object.fromEntries(loaded) });
      return subscribeRefTable(source.bridge, entry.tableId, source.projection, {
        read: async (signal, approval) => {
          const catalog = await readRefCatalog(source.bridge, entry, signal);
          if (signal.aborted) return;
          loaded.set(entryKey, approval === undefined ? catalog : { ...catalog, approval });
          publish();
        },
        unavailable: (blocking, denied) => {
          const unavailable = denied ? DENIED_REF_TABLE : blocking ? LOADING_REF_TABLE : EMPTY_REF_TABLE;
          if (loaded.get(entryKey) === unavailable) return;
          loaded.set(entryKey, unavailable);
          publish();
        },
      });
    });
    return () => {
      for (const stop of stops) stop();
    };
  }, [source]);

  return useMemo(() => {
    if (key === "") return {};
    // Never expose another bridge's rows while switching scopes.
    const values = data?.source === source ? data.values : undefined;
    const view: RefTableDataMap = {};
    for (const entryKey of key.split("\u0001")) view[entryKey] = values?.[entryKey] ?? LOADING_REF_TABLE;
    return view;
  }, [data, key, source]);
}

export { loadFullPages, refEntryKey, refEntryOf, useRefTables };
export type { RefTableData, RefTableDataMap, RefTableEntry };
