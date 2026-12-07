import { useMemo, useRef, useState } from "react";

import type { DatabaseTableRow, RefCell } from "./models";

type RowStructureChange =
  { kind: "remove"; rowIds: ReadonlySet<string> } | { kind: "move"; rowId: string; beforeRowId: string | null };

interface ProjectedChange {
  token: symbol;
  session: object;
  change: RowStructureChange;
  committedSeq?: number;
}

// Structural edits project order and visibility without replacing the rows
// that hold cell edits. Rejection removes just its projection.
function useRowProjection(
  session: object,
  pageRef: RefCell<{ asOfSeq: number }>,
  rows: DatabaseTableRow[],
  pendingRow: DatabaseTableRow | null
) {
  const [changes, setChanges] = useState<ProjectedChange[]>([]);
  const { visibleRows, visiblePending } = useMemo(() => {
    let visibleRows = rows;
    let visiblePending = pendingRow;
    for (const { session: owner, change } of changes) {
      if (owner !== session) continue;
      if (change.kind === "remove") {
        visibleRows = visibleRows.filter((row) => !change.rowIds.has(row.rowId));
        if (visiblePending !== null && change.rowIds.has(visiblePending.rowId)) visiblePending = null;
      } else {
        visibleRows = moveBefore(visibleRows, change.rowId, change.beforeRowId);
      }
    }
    return { visibleRows, visiblePending };
  }, [changes, pendingRow, rows, session]);
  const visibleRowsRef = useRef(visibleRows);
  const visiblePendingRef = useRef(visiblePending);
  visibleRowsRef.current = visibleRows;
  visiblePendingRef.current = visiblePending;

  const apply = (change: RowStructureChange) => {
    const token = Symbol();
    setChanges((current) => [...current.filter((entry) => entry.session === session), { token, session, change }]);
    return (committedSeq?: number) => {
      const covered = committedSeq === undefined || committedSeq <= pageRef.current.asOfSeq;
      setChanges((current) =>
        covered
          ? current.filter((entry) => entry.token !== token)
          : current.map((entry) => (entry.token === token ? { ...entry, committedSeq } : entry))
      );
    };
  };

  // A receipt can precede its snapshot. Keep the edit visible until the
  // snapshot covers it, without masking fresh rows after a rebaseline.
  const acceptSnapshot = (asOfSeq: number) => {
    setChanges((current) =>
      current.filter(
        (entry) => entry.session === session && (entry.committedSeq === undefined || entry.committedSeq > asOfSeq)
      )
    );
  };
  const reset = () => setChanges([]);

  return { visibleRows, visiblePending, visibleRowsRef, visiblePendingRef, apply, acceptSnapshot, reset };
}

function moveBefore(rows: DatabaseTableRow[], rowId: string, beforeRowId: string | null): DatabaseTableRow[] {
  const from = rows.findIndex((row) => row.rowId === rowId);
  if (from === -1 || rowId === beforeRowId) return rows;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  const target = beforeRowId === null ? -1 : next.findIndex((row) => row.rowId === beforeRowId);
  next.splice(target === -1 ? next.length : target, 0, moved!);
  return next;
}

export { useRowProjection };
export type { RowStructureChange };
