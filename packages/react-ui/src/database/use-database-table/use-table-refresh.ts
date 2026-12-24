import { useCallback } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { DatabaseBridge, FilterInput, SortInput, TableSnapshot } from "../bridge";
import type { RefCell } from "./models";
import { snapshotForView } from "./projected-filter";
import { recoverReadFailure } from "./read-failure";
import { applySnapshotState } from "./table-stream-state";
import type { TableStreamState } from "./table-stream-state";
import { isFatalTableError } from "./utils";
import { viewOverSchema } from "./view-over-schema";
import type { BlockView } from "./view-over-schema";

interface TableRefreshContext {
  bridge: DatabaseBridge;
  tableId: string;
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
  wireQuery: (view: BlockView) => { filter?: FilterInput; sort?: SortInput };
  identity: object;
  filterKey: string;
  sortKey: string;
  isCurrent: () => boolean;
  state: TableStreamState;
  controls: RefCell<{
    die: (error: unknown) => void;
    deferRefresh: (onApplied?: (snapshot: TableSnapshot) => void) => boolean;
  } | null>;
  noteError: (error: unknown) => void;
}

function useTableRefresh(ctx: TableRefreshContext): (onApplied?: (snapshot: TableSnapshot) => void) => void {
  const {
    bridge,
    tableId,
    filter,
    sort,
    wireQuery,
    identity,
    filterKey,
    sortKey,
    isCurrent,
    state,
    controls,
    noteError,
  } = ctx;
  return useCallback(
    (onApplied?: (snapshot: TableSnapshot) => void) => {
      const generation = state.sessionGenRef.current;
      const current = () => isCurrent() && state.streamAliveRef.current && state.sessionGenRef.current === generation;
      if (!current()) return;
      const guardedCallback =
        onApplied === undefined
          ? undefined
          : (snapshot: TableSnapshot) => {
              if (current()) onApplied(snapshot);
            };
      if (controls.current?.deferRefresh(guardedCallback)) return;
      void (async () => {
        const token = ++state.loadTokenRef.current;
        const errorVersion = state.errorRef.current;
        try {
          const snapshot = await snapshotForView(
            bridge,
            tableId,
            wireQuery(viewOverSchema({ filter, sort }, state.descriptionRef.current?.columns)),
            state,
            () => current() && token === state.loadTokenRef.current
          );
          if (token !== state.loadTokenRef.current || !current()) return;
          applySnapshotState(state, snapshot);
          recoverReadFailure(state, errorVersion, null);
          guardedCallback?.(snapshot);
        } catch (operationError) {
          if (token !== state.loadTokenRef.current || !current()) return;
          if (isFatalTableError(operationError)) controls.current?.die(operationError);
          else {
            noteError(operationError);
            state.readFailureRef.current = { version: state.errorRef.current, cursor: null };
          }
        }
      })();
    },
    [identity, filterKey, sortKey]
  );
}

export { useTableRefresh };
