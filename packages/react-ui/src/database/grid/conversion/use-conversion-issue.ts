import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import type { UseDatabaseTable } from "../../use-database-table";

interface ConversionIssueContext {
  data: UseDatabaseTable;
  tableRef: RefObject<HTMLDivElement | null>;
  selectCell: (rowId: string, columnId: string) => void;
}

type IssueNavigation =
  | { kind: "idle" | "unavailable" }
  | {
      kind: "pending";
      table: HTMLDivElement | null;
      rowId: string;
      columnId: string;
      attemptedCursors: ReadonlySet<string>;
    };

const HEADER_SELECTOR = ":scope > [data-slot='docblocks/database-header-cell']";
const CELL_SELECTOR = ":scope > [data-slot='docblocks/database-cell']";

function useConversionIssue({ data, tableRef, selectCell }: ConversionIssueContext) {
  const [navigation, setNavigation] = useState<IssueNavigation>({ kind: "idle" });
  const pageRef = useRef<{ table: HTMLDivElement } | null>(null);

  function goTo(rowId: string, columnId: string) {
    setNavigation({ kind: "pending", table: tableRef.current, rowId, columnId, attemptedCursors: new Set() });
  }

  useLayoutEffect(() => {
    return () => {
      pageRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (navigation.kind !== "pending") return;
    const { table, rowId, columnId, attemptedCursors } = navigation;
    if (data.phase !== "ready" || data.table === null || !table || tableRef.current !== table) {
      setNavigation({ kind: "unavailable" });
      return;
    }

    const rowLoaded = data.pendingRow?.rowId === rowId || data.rows.some((row) => row.rowId === rowId);
    if (rowLoaded) {
      const cell = Array.from(table.querySelectorAll<HTMLElement>(CELL_SELECTOR)).find(
        (element) => element.dataset.rowId === rowId && element.dataset.columnId === columnId
      );
      if (!cell) {
        setNavigation({ kind: "unavailable" });
        return;
      }
      // The dialog has committed its close before focus moves to the grid.
      setNavigation({ kind: "idle" });
      cell.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      table.focus({ preventScroll: true });
      selectCell(rowId, columnId);
      return;
    }

    const columnVisible = Array.from(table.querySelectorAll<HTMLElement>(HEADER_SELECTOR)).some(
      (element) => element.dataset.columnId === columnId
    );
    const cursor = data.nextCursor;
    if (!columnVisible || data.error !== null || data.errorCode !== null) {
      setNavigation({ kind: "unavailable" });
      return;
    }
    if (pageRef.current?.table === table) return;
    if (cursor === null || attemptedCursors.has(cursor)) {
      setNavigation({ kind: "unavailable" });
      return;
    }

    const page = { table };
    pageRef.current = page;
    async function readPage(attemptedCursor: string) {
      let failed = false;
      try {
        await data.loadMore();
      } catch {
        failed = true;
      }
      if (pageRef.current !== page) return;
      pageRef.current = null;
      // A dropped read can settle without changing the table. Mark its
      // cursor so the next commit cannot restart the same read.
      setNavigation((current) => {
        if (current.kind !== "pending" || current.table !== table) return current;
        if (failed) return { kind: "unavailable" };
        return { ...current, attemptedCursors: new Set([...current.attemptedCursors, attemptedCursor]) };
      });
    }
    void readPage(cursor);
  }, [data, navigation, selectCell, tableRef]);

  return { goTo, unavailable: navigation.kind === "unavailable" };
}

export { useConversionIssue };
