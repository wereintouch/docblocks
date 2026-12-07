import { useCallback, useRef, useState } from "react";
import type { SetStateAction } from "react";

import type { DatabaseTableRow } from "./models";

function useRowValue<T>(initial: T) {
  const [value, renderValue] = useState(initial);
  const ref = useRef(initial);
  const set = useCallback((action: SetStateAction<T>) => {
    const next = typeof action === "function" ? (action as (previous: T) => T)(ref.current) : action;
    ref.current = next;
    renderValue(() => next);
  }, []);
  return [value, ref, set] as const;
}

// Writes read the latest row versions synchronously, including edits that
// React has not rendered yet. React state publishes those versions to the grid.
function useRowState() {
  const [rows, rowsRef, setRows] = useRowValue<DatabaseTableRow[]>([]);
  const [pendingRow, pendingRowRef, setPendingRow] = useRowValue<DatabaseTableRow | null>(null);
  return { rows, rowsRef, setRows, pendingRow, pendingRowRef, setPendingRow };
}

export { useRowState };
