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
 * broken ref table (the unknown id) stands the empty data (the lenient
 * read).
 */
import { useEffect, useMemo, useState } from "react";

import { ENUM_OPTION_COLOR_COLUMN, isBridgeError } from "../bridge";
import type { BridgeColumn } from "../bridge";
import type { Column, DatabaseBridge, RowWire, SubscriptionHandle } from "../bridge";

/** The cursor's continuation's retry bound (the `cursor_expired` over
 *  the concurrent commit stands the fresh snapshot; the bound stands the
 *  churn's livelock — over it the partial page set stands the lenient
 *  read). */
const REF_LOAD_ATTEMPTS = 3;

/** One page set of a ref table (the rows of every page + the schema's
 *  first snapshot + the last page's `R`). */
interface FullPages {
  rows: RowWire[];
  asOfSeq: number;
  columns: Column[];
}

/** Loads one page set over the cursor's continuation (the full page set
 *  — the loop runs to the tail; the `cursor_expired` over the concurrent
 *  commit stands the fresh snapshot's retry, and the churn over the last
 *  attempt stands the partial set — the lenient read). The schema stands
 *  the first snapshot's (the page set's stand — the color column's id
 *  lookup). */
async function loadFullPages(bridge: DatabaseBridge, tableId: string): Promise<FullPages> {
  let partial: FullPages = { rows: [], asOfSeq: 0, columns: [] };
  for (let attempt = 0; attempt < REF_LOAD_ATTEMPTS; attempt += 1) {
    const snapshot = await bridge.snapshotTable(tableId, {});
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
        for (const row of page.rows) rows.push(row);
        cursor = page.nextCursor;
        asOfSeq = page.asOfSeq;
        queryFingerprint = page.queryFingerprint;
      } catch (pageError) {
        // The cursor's snapshot boundary advanced (the concurrent commit):
        // the fresh snapshot's retry (the loop's stand).
        if (isBridgeError(pageError) && pageError.code === "cursor_expired" && attempt < REF_LOAD_ATTEMPTS - 1) {
          break;
        }
        throw pageError;
      }
    }
    partial = { rows, asOfSeq, columns };
    if (cursor === null) return partial;
  }
  // The cursor expired over every attempt: the partial page set stands the
  // lenient read (the refresh's next event stands the next load).
  return partial;
}

/** The loaded ref-table data: the row ids in the row order + the row
 *  displays (rowId → the display text) + the option colors (rowId → the
 *  `color` column's hex — the absent value stands none). `loading` marks
 *  the entry's first load (the cell shows a skeleton instead of the raw
 *  row id); a failed load stands the empty data without the mark (the
 *  lenient raw stand). */
interface RefTableData {
  rowIds: string[];
  displays: Record<string, string>;
  colors: Record<string, string>;
  loading?: boolean;
}

/** The first load's placeholder (the entry seeded before its data lands):
 *  no rows, no displays, the loading mark. */
const LOADING_REF_TABLE: RefTableData = { rowIds: [], displays: {}, colors: {}, loading: true };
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

/**
 * Loads the ref tables' data (the rows + the displays + the colors) and
 * keeps it live over the tables' own events. `entries` — the distinct ref
 * entries (the caller dedups — the serialized key stands the fetch + the
 * subscription set); the displays resolve over each entry's declared
 * display column, the colors over the declared color column.
 */
function useRefTables(bridge: DatabaseBridge, entries: RefTableEntry[]): RefTableDataMap {
  // The outer join stands a delimiter distinct from the entry key's own
  // (`refEntryKey` uses `\u0000`), so the split recovers each entry key
  // intact.
  const key = entries.map(refEntryKey).sort().join("\u0001");
  const [data, setData] = useState<RefTableDataMap>({});

  useEffect(() => {
    if (key === "") {
      setData({});
      return;
    }
    let live = true;
    const entryKeys = key.split("\u0001");
    const loaded = new Map<string, RefTableData>();
    // The per-entry in-flight coalescing: a bridge event that arrives over
    // the running load marks the entry pending instead of firing a second
    // full load (a burst coalesces into the running load plus one trailing
    // load), and the pending's re-run stands over the running load's
    // write, so overlapping loads never interleave their states.
    const inFlight = new Set<string>();
    const pending = new Set<string>();
    const runEntry = async (entryKey: string): Promise<void> => {
      const [tableId, displayColumn, colorColumn] = entryKey.split("\u0000");
      try {
        // The full page set (the cursor's continuation to the tail — the
        // catalog stands complete) + the schema stand the entry's data;
        // the color stands the consumer-declared column's id (the legacy
        // `color` name's fallback over a catalog without the declaration).
        const pageSet = await loadFullPages(bridge, tableId!);
        const rows = pageSet.rows;
        const rowIds = rows.map((row) => row.id);
        const rawDisplays = await bridge.resolveRowDisplay(tableId!, {
          rowIds,
          ...(displayColumn === "" || displayColumn === undefined ? {} : { displayColumn }),
        });
        // The row's ids stand the bridge's data (the `__proto__`'s id
        // stands the inert own entry, not the prototype's write):
        // the null-prototype's map.
        const displays: Record<string, string> = Object.create(null);
        for (const [rowId, display] of Object.entries(rawDisplays)) {
          if (display !== null) displays[rowId] = display;
        }
        const colorColumnId =
          colorColumn !== undefined && colorColumn !== ""
            ? colorColumn
            : pageSet.columns.find((column) => column.name === ENUM_OPTION_COLOR_COLUMN)?.id;
        const colors: Record<string, string> = Object.create(null);
        for (const row of rows) {
          const color = colorColumnId !== undefined ? row.cells[colorColumnId] : undefined;
          if (typeof color === "string" && color !== "") colors[row.id] = color;
        }
        const value: RefTableData = { rowIds, displays, colors };
        loaded.set(entryKey, value);
        if (live) setData(Object.fromEntries(loaded));
      } catch {
        // The broken ref table (the unknown id / the transport error):
        // the empty stand (the lenient read — the cell keeps its raw
        // value display).
        loaded.set(entryKey, { rowIds: [], displays: {}, colors: {} });
        if (live) setData(Object.fromEntries(loaded));
      }
    };
    const refreshEntry = (entryKey: string): void => {
      if (inFlight.has(entryKey)) {
        pending.add(entryKey);
        return;
      }
      inFlight.add(entryKey);
      void runEntry(entryKey).finally(() => {
        inFlight.delete(entryKey);
        if (pending.delete(entryKey)) refreshEntry(entryKey);
      });
    };
    const refreshAll = (): void => {
      for (const entryKey of entryKeys) refreshEntry(entryKey);
    };
    refreshAll();
    // The live channel per entry: the snapshot's R stands the replay
    // cursor, any envelope stands the refresh, and a reset signal stands
    // the re-snapshot + the re-subscription.
    const handles: SubscriptionHandle[] = [];
    const open = async (entryKey: string): Promise<void> => {
      const tableId = entryKey.split("\u0000")[0]!;
      try {
        // The snapshot's `R` stands the replay cursor (the snapshot's
        // first page — the full page set's continuation stands no
        // subscription's cursor).
        const snapshot = await bridge.snapshotTable(tableId, {});
        if (!live) return;
        let handle: SubscriptionHandle | null = null;
        handle = bridge.subscribeTable(
          tableId,
          { afterSeq: snapshot.page.asOfSeq },
          {
            ready: () => undefined,
            event: () => refreshEntry(entryKey),
            status: () => undefined,
            error: () => undefined,
            reset: () => {
              if (!live) return;
              if (handle !== null) {
                handles.splice(handles.indexOf(handle), 1);
                handle.unsubscribe();
              }
              void open(entryKey);
            },
          }
        );
        handles.push(handle);
      } catch {
        // The broken table stands the empty data (the lenient read) —
        // the subscription stands none.
      }
    };
    for (const entryKey of entryKeys) void open(entryKey);
    return () => {
      live = false;
      for (const handle of handles) handle.unsubscribe();
    };
    // The key (the serialized entry set) stands the effect's identity.
  }, [bridge, key]);

  // The current entries stand complete: an entry without its data stands
  // the loading placeholder (the first render and every live refresh keep
  // the loaded data — only the first load stands the mark).
  return useMemo(() => {
    if (key === "") return {};
    const view: RefTableDataMap = {};
    for (const entryKey of key.split("\u0001")) view[entryKey] = data[entryKey] ?? LOADING_REF_TABLE;
    return view;
  }, [data, key]);
}

export { loadFullPages, refEntryKey, refEntryOf, useRefTables };
export type { RefTableData, RefTableDataMap, RefTableEntry };
