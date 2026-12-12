import { useLayoutEffect, useRef } from "react";

import type { GridBodyProps } from "./models";
import { columnConditions, withoutColumnConditions } from "./view-state";

interface FormulaFilterOptions extends Pick<GridBodyProps, "readView" | "onViewChange" | "readOnly"> {
  schemaRevision: string | null;
  captureTail: () => () => boolean;
}

interface PendingTypeChange {
  revision: string;
  columnId: string;
  obsolete?: Map<string, number>;
}

/** A snapshot can precede the save receipt, or an obsolete operator can prevent the snapshot
 * from loading until the receipt allows a filter repair. Only a local save can issue a patch. */
function useFormulaFilters({ schemaRevision, captureTail, readView, onViewChange, readOnly }: FormulaFilterOptions) {
  const pending = useRef(new Set<PendingTypeChange>());
  useLayoutEffect(() => {
    const changes = pending.current;
    return () => changes.clear();
  }, []);
  useLayoutEffect(() => {
    if (readOnly || schemaRevision === null) {
      pending.current.clear();
      return;
    }
    for (const change of pending.current) {
      if (change.revision === schemaRevision) continue;
      // Once the new type is visible, conditions can cease to be obsolete but never become obsolete again.
      const current = columnConditions(readView()?.filter, change.columnId);
      if (!change.obsolete) change.obsolete = current;
      else {
        for (const [key, count] of change.obsolete) {
          const remaining = Math.min(count, current.get(key) ?? 0);
          if (remaining === 0) change.obsolete.delete(key);
          else change.obsolete.set(key, remaining);
        }
      }
    }
  });

  return (columnId: string) => {
    if (schemaRevision === null || readOnly) return;
    const active = captureTail();
    const change: PendingTypeChange = { revision: schemaRevision, columnId };
    pending.current.add(change);
    return (committed: boolean) => {
      if (!pending.current.delete(change) || !committed || !active()) return;
      const current = readView()?.filter;
      if (!current) return;
      const filter = withoutColumnConditions(current, columnId, change.obsolete ?? columnConditions(current, columnId));
      if (filter !== current) onViewChange({ filter });
    };
  };
}

export { useFormulaFilters };
