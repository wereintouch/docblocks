import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { BridgeError } from "../bridge";
import type { useDatabaseTableSession } from "../use-database-table";
import type { DetailRow } from "../use-database-table/models";

type Details = { row: DetailRow; autoEdit: boolean; committed?: number };
type CardWrites = ReturnType<typeof useDatabaseTableSession>["cards"];

function useRowDetails(
  cards: CardWrites,
  readOnly: boolean,
  lookup: (id: string, committed: number) => DetailRow | undefined
) {
  const [details, setDetails] = useState<Details>();
  const current = useRef<Details | undefined>(undefined);
  const writable = useRef(false);
  const publish = useCallback((next?: Details) => {
    current.current = next;
    setDetails(next);
  }, []);
  const open = useCallback((row: DetailRow, autoEdit = false) => publish({ row, autoEdit }), [publish]);
  useLayoutEffect(() => {
    writable.current = !readOnly;
    return () => {
      writable.current = false;
    };
  }, [readOnly]);
  // A filter or a new page can exclude the row while a draft is open. Retain the last known snapshot for CAS and Undo.
  const observed = details && lookup(details.row.id, details.committed ?? 0);
  useLayoutEffect(() => {
    if (details && current.current === details && observed && observed.revision !== details.row.revision)
      publish({ ...details, row: observed });
  }, [observed, details, publish]);
  async function save(id: string, value: unknown, revision: string) {
    const baseline = current.current;
    if (!writable.current || !baseline || baseline.row.id !== details?.row.id)
      throw new BridgeError("forbidden", "Row editing is unavailable.");
    if (baseline.row.revision !== revision) throw new BridgeError("conflict", "The row changed during editing.");
    let next = revision;
    await cards.editCard(baseline.row, { [id]: value }, revision, (row, committed) => {
      next = row.revision;
      // A queued flush can start before React renders the receipt. Advance the baseline synchronously.
      if (writable.current && current.current === baseline) publish({ ...baseline, row, committed });
    });
    return next;
  }
  return {
    details,
    open,
    close: () => publish(),
    save: readOnly ? undefined : save,
  };
}

export { useRowDetails };
export type { CardWrites };
