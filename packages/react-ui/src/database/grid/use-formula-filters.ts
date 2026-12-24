import { useLayoutEffect, useRef } from "react";

import { observePredicates, prunePredicates, restorePredicates } from "./filter-predicate-history";
import type { PredicateObservation, PredicateRemoval } from "./filter-predicate-history";
import type { GridBodyProps } from "./models";

interface FormulaFilterOptions extends Pick<GridBodyProps, "readView" | "onViewChange" | "readOnly"> {
  schemaRevision: string | null;
  captureTail: () => () => boolean;
}

interface PendingTypeChange {
  revision: string;
  columnId: string;
  prune: boolean;
  obsolete?: PredicateObservation | null;
}

/** A snapshot can precede the receipt, or an obsolete operator can block the snapshot until
 * a successful receipt allows a filter repair. Only a committed local change can patch the view. */
function useFormulaFilters(options: FormulaFilterOptions) {
  const latest = useRef(options);
  const epoch = useRef<symbol | null>(null);
  const pending = useRef(new Set<PendingTypeChange>());
  useLayoutEffect(() => {
    const changes = pending.current;
    return () => {
      epoch.current = null;
      changes.clear();
    };
  }, []);
  useLayoutEffect(() => {
    latest.current = options;
    const { readOnly, schemaRevision, readView } = options;
    if (readOnly || schemaRevision === null) {
      epoch.current = null;
      pending.current.clear();
      return;
    }
    epoch.current ??= Symbol();
    for (const change of pending.current) {
      if (!change.prune || change.revision === schemaRevision || change.obsolete === null) continue;
      const current = readView()?.filter;
      change.obsolete = current ? observePredicates(current, change.columnId, change.obsolete) : null;
    }
  });

  return (columnId: string) => {
    const lifetime = epoch.current;
    const revision = latest.current.schemaRevision;
    if (lifetime === null || revision === null) return;
    const originalScope = latest.current.captureTail();
    let next: "undo" | "redo" | undefined;
    let removal: PredicateRemoval | undefined;
    let reversing = false;

    const beginAttempt = (revision: string, prune: boolean, active: () => boolean) => {
      const change: PendingTypeChange = { revision, columnId, prune };
      pending.current.add(change);
      return (committed: boolean) => {
        if (!pending.current.delete(change)) return;
        reversing = false;
        if (!committed || epoch.current !== lifetime || !originalScope() || !active()) return;

        const view = latest.current;
        const current = view.readView()?.filter;
        let filter = current;
        next = prune ? "undo" : "redo";
        if (prune) {
          removal = undefined;
          if (current && change.obsolete !== null) {
            const obsolete = observePredicates(current, columnId, change.obsolete);
            ({ filter, removal } = prunePredicates(current, columnId, obsolete));
          }
        } else {
          if (current && removal) filter = restorePredicates(current, columnId, removal);
          removal = undefined;
        }
        if (filter !== current) view.onViewChange({ filter });
      };
    };

    return Object.assign(beginAttempt(revision, true, originalScope), {
      beginReverse() {
        const currentRevision = latest.current.schemaRevision;
        if (!next || reversing || epoch.current !== lifetime || currentRevision === null || !originalScope()) return;
        reversing = true;
        return beginAttempt(currentRevision, next === "redo", latest.current.captureTail());
      },
    });
  };
}

export { useFormulaFilters };
