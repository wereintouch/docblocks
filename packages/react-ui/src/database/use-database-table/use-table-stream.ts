/**
 * The table's snapshot + stream state: the bootstrap stands the normative
 * order (the protocol negotiation, the `snapshotTable` over the `R`, the
 * `subscribeTable` over `afterSeq: R`), the envelope's page REFETCH (the
 * fresh snapshot over the fresh `R` — the in-place refill is not a stand;
 * the live subscription stays alive over the refetch), the stream's chain
 * as the loss detector (the gapped `seq` stands the full rebaseline), the
 * fatal codes' death, and the next page's continuation (the cursor + the
 * query's snapshot boundary).
 */
import { useEffect, useRef } from "react";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { DatabaseBridge, FilterInput, SortInput, SubscriptionHandle, TableSnapshot } from "../bridge";
import { validateProtocolDescriptor } from "../bridge";
import { createBootstrapRefresh } from "./bootstrap-refresh";
import { bootstrapSnapshotOf } from "./bootstrap-snapshot";
import { SEQ_DEDUP_WINDOW } from "./constants";
import { recoverReadFailure } from "./read-failure";
import { resetStreamState } from "./reset-stream-state";
import { applySnapshotState } from "./table-stream-state";
import type { TableStreamState } from "./table-stream-state";
import { isFatalTableError } from "./utils";
import { viewOverSchema } from "./view-over-schema";
import type { BlockView } from "./view-over-schema";

interface TableStreamContext {
  bridge: DatabaseBridge;
  tableId: string;
  /** The block's view (the fallback's normalization source). */
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
  /** The wire query of a normalized view. */
  wireQuery: (view: BlockView) => { filter?: FilterInput; sort?: SortInput };
  filterKey: string;
  /** The sort's serialized key (the effect's identity). */
  sortKey: string;
  loadVersion: number;
  state: TableStreamState;
  noteError: (operationError: unknown) => void;
  controls: {
    current: {
      die: (error: unknown) => void;
      reset: (preserveSession?: boolean) => void;
      deferRefresh: (onApplied?: (snapshot: TableSnapshot) => void) => boolean;
    } | null;
  };
}

/** The bootstrap + the live subscription over the stream's chain. */
function useTableStream(ctx: TableStreamContext): boolean {
  const { bridge, tableId, filter, sort, wireQuery, filterKey, sortKey, loadVersion, state, noteError } = ctx;
  const { loadTokenRef, subGenRef } = state;
  // The view over the last known schema (the bootstrap's repair updates the
  // schema before the retry; the refetches normalize against it).
  const currentView = (): BlockView => viewOverSchema({ filter, sort }, state.descriptionRef.current?.columns);
  // Only an identity change replaces the ready surface with the loading
  // card. A filter/rebaseline keeps the current rows until its snapshot arrives.
  const loadedIdentityRef = useRef<{ bridge: DatabaseBridge; tableId: string } | null>(null);
  const applySnapshot = (snapshot: TableSnapshot, clearError = false) =>
    applySnapshotState(state, snapshot, clearError);

  // The bootstrap: the protocol negotiation, the snapshot (the `R`), then
  // the live subscription over `afterSeq: R`.
  useEffect(() => {
    const loadedIdentity = loadedIdentityRef.current;
    const sameIdentity = loadedIdentity?.bridge === bridge && loadedIdentity.tableId === tableId;
    state.setPendingRow(null);
    state.setNextCursor(null);
    state.streamAliveRef.current = true;
    if (!sameIdentity) {
      loadedIdentityRef.current = null;
      state.resetRowStructure();
      state.setTable(null);
      state.setRows([]);
      state.revisionsRef.current = new Map();
    }
    let disposed = false;
    let handle: SubscriptionHandle | null = null;
    let lastSeenSeq: number | null = null;
    const refresh = createBootstrapRefresh();
    const seenSeqs = new Set<number>();

    // The table's death stand (the fatal code over the read / the
    // stream): the sensitive cache stands cleared, the delivery stands
    // stopped, the phase stands broken (the grid's error surface).
    const die = (operationError: unknown): void => {
      resetStreamState(state);
      state.resetHistory();
      if (handle !== null) handle.unsubscribe();
      loadedIdentityRef.current = null;
      // The death ends the session: the pending reads' late successes +
      // the stale deliveries stand dropped; the retry stands revival. The
      // generation bump stands the in-flight write tails' drop over the
      // revived session (the liveness flag alone would revive with it).
      state.streamAliveRef.current = false;
      refresh.clear();
      state.sessionGenRef.current++;
      state.loadTokenRef.current++;
      state.subGenRef.current++;
      state.setPhase("broken");
      noteError(operationError);
    };

    const refetch = async (): Promise<void> => {
      // The event's page refetch: the fresh snapshot over the fresh `R` —
      // the live subscription is NOT re-opened over it.
      const token = ++loadTokenRef.current;
      const errorVersion = state.errorRef.current;
      try {
        const snapshot = await bridge.snapshotTable(tableId, wireQuery(currentView()));
        if (disposed || token !== loadTokenRef.current) return;
        applySnapshot(snapshot);
        recoverReadFailure(state, errorVersion, null);
      } catch (refetchError) {
        // The token's stand: a superseded read's outcome (the late success,
        // the late refusal) stands no state over the fresh request.
        if (disposed || token !== loadTokenRef.current) return;
        // The fatal code stands the death (the table gone over the
        // refetch).
        if (isFatalTableError(refetchError)) {
          die(refetchError);
          return;
        }
        // The non-fatal refusal stands the current request's error (the
        // page keeps the last read over the note; the retry's re-read is
        // the recovery — the re-mutation's stand is absent).
        noteError(refetchError);
        state.readFailureRef.current = { version: state.errorRef.current, cursor: null };
      }
    };

    const bootstrap = async (): Promise<void> => {
      refresh.start();
      const myGen = ++subGenRef.current; // the previous subscription's deliveries stand stale
      const token = ++loadTokenRef.current;
      const errorVersion = state.errorRef.current;
      const clearInitialError = loadedIdentityRef.current === null;
      handle?.unsubscribe();
      handle = null;
      if (!disposed && !sameIdentity) state.setPhase("loading");
      try {
        const descriptor = await bridge.describeProtocol();
        if (disposed || token !== loadTokenRef.current) return;
        // The version / the baseline-capability mismatch stands the
        // `protocol_mismatch` — the silent downgrade is not a stand.
        validateProtocolDescriptor(descriptor);
        state.setCapabilities(descriptor.capabilities);
        // The stale view's repair resets over the fresh bootstrap (the
        // caller's doc write echoes as the clean props).
        state.setNormalizedView(undefined);
        const snapshot = await bootstrapSnapshotOf({
          bridge,
          tableId,
          filter,
          sort,
          wireQuery,
          currentView,
          descriptionRef: state.descriptionRef,
          setNormalizedView: state.setNormalizedView,
          isCurrent: () => !disposed && token === loadTokenRef.current,
        });
        if (disposed || token !== loadTokenRef.current) return;
        // The chain's first link: the snapshot's `R` (the first replayed
        // envelope must chain to it; the null prevSeq stands the table's
        // first envelope over the empty head).
        lastSeenSeq = snapshot.page.asOfSeq;
        seenSeqs.clear();
        loadedIdentityRef.current = { bridge, tableId };
        applySnapshot(snapshot, clearInitialError && state.errorRef.current === errorVersion);
        recoverReadFailure(state, errorVersion, null);
        refresh.apply(snapshot);
        // The subscription opens only AFTER the snapshot resolves (the
        // bootstrap's stand).
        const newHandle = bridge.subscribeTable(
          tableId,
          { afterSeq: snapshot.page.asOfSeq },
          {
            ready: () => undefined,
            event: (envelope) => {
              if (disposed || myGen !== subGenRef.current) return;
              if (seenSeqs.has(envelope.seq)) return; // the at-least-once dedup
              const last = lastSeenSeq; // the snapshot's `R` over the first frame
              if (last === null) return; // the subscription stands before the snapshot (unreachable)
              // The stale duplicate (the seq at or below the head, absent
              // from the dedup set — the set is cleared over the
              // rebaseline, the at-least-once redelivery stands over the
              // resubscribe): the drop (the snapshot's `R` stands the state
              // up to the head) — the rebaseline stand is reserved for the
              // gap (the envelope chaining past the head with a prevSeq
              // before it), and the stale redelivery must not loop the
              // bootstrap.
              if (envelope.seq <= last) return;
              const chains = envelope.prevSeq === last || (last === 0 && envelope.prevSeq === null);
              if (!chains) {
                // The chain broke (a loss, an out-of-order frame): the full
                // rebaseline over the fresh `R`.
                seenSeqs.clear();
                void bootstrap();
                return;
              }
              lastSeenSeq = envelope.seq;
              seenSeqs.add(envelope.seq);
              // The window's bound (the long session's growth stands
              // bounded): the stale check — the seq at or below the
              // head's drop — protects the pruned seqs over the clear.
              if (seenSeqs.size >= SEQ_DEDUP_WINDOW) seenSeqs.clear();
              // The `commit` and the `invalidate` both stand the page
              // refetch (the rebaseline is NOT an in-place refill); the
              // subscription stays alive over it.
              void refetch();
            },
            status: () => undefined,
            error: (operationError) => {
              if (disposed || myGen !== subGenRef.current) return;
              // The fatal code over the stream stands the death (the
              // table gone / the permission lost — the delivery stops);
              // the rest stands the transient display.
              if (isFatalTableError(operationError)) {
                die(operationError);
                return;
              }
              noteError(operationError);
            },
            reset: () => {
              // The forced rebaseline signal (the replay expired, the
              // permission lost, the gap detected): the fresh snapshot +
              // the re-subscription over the fresh `R`.
              if (disposed || myGen !== subGenRef.current) return;
              reset();
            },
          }
        );
        if (disposed || myGen !== subGenRef.current) newHandle.unsubscribe();
        else handle = newHandle;
        if (!disposed && myGen === subGenRef.current) {
          refresh.stop();
          if (refresh.takePending()) void refetch();
        }
      } catch (bootstrapError) {
        if (disposed || token !== loadTokenRef.current) return;
        refresh.stop();
        // The fatal code stands the death: the sensitive cache stands
        // cleared (the stale rows of the previous table over the relink)
        // — not just the broken phase.
        if (isFatalTableError(bootstrapError)) {
          die(bootstrapError);
          return;
        }
        state.setPhase("broken");
        noteError(bootstrapError);
        state.readFailureRef.current = { version: state.errorRef.current, cursor: null };
      }
    };

    const reset = (preserveSession = false) => {
      if (disposed || !state.streamAliveRef.current) return;
      resetStreamState(state);
      if (!preserveSession) state.resetHistory();
      if (!preserveSession) {
        refresh.clear();
        state.errorRef.current++;
        state.setError(null);
        state.setErrorCode(null);
        loadedIdentityRef.current = null;
        state.sessionGenRef.current++;
        state.readFailureRef.current = null;
      }
      state.setPhase("loading");
      void bootstrap();
    };
    ctx.controls.current = {
      die,
      reset,
      deferRefresh: refresh.defer,
    };
    void bootstrap();
    return () => {
      ctx.controls.current = null;
      disposed = true;
      loadTokenRef.current++;
      if (handle !== null) handle.unsubscribe();
    };
    // The filter / the sort by their serialized keys (the store re-renders
    // with a fresh object reference only when the block's JSON changed).
  }, [bridge, tableId, filterKey, sortKey, loadVersion]);

  const loaded = loadedIdentityRef.current;
  return loaded?.bridge === bridge && loaded.tableId === tableId;
}

export { applySnapshotState, useTableStream };
export type { TableStreamContext, TableStreamState };
