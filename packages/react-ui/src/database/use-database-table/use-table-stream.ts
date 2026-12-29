import { useEffect, useRef } from "react";

import { BridgeError, validateProtocolDescriptor } from "../bridge";
import type { DatabaseBridge, SubscriptionHandle } from "../bridge";
import { createBootstrapRefresh } from "./bootstrap-refresh";
import { bootstrapSnapshotOf } from "./bootstrap-snapshot";
import { snapshotForView } from "./projected-filter";
import { recoverReadFailure } from "./read-failure";
import { resetStreamState } from "./reset-stream-state";
import { applySnapshotState } from "./table-stream-state";
import type { TableStreamContext, TableStreamState } from "./table-stream-state";
import { isFatalTableError } from "./utils";
import { viewOverSchema } from "./view-over-schema";
import type { BlockView } from "./view-over-schema";

/** Each subscription owns one replay cursor. Snapshot reads also have a token
 * so a newer page can supersede an earlier request without closing the stream. */
function useTableStream(ctx: TableStreamContext) {
  const { bridge, tableId, filter, sort, wireQuery, queryKey, loadVersion, state, noteError } = ctx;
  const { loadTokenRef, subGenRef, expectedProjection, readiness } = state;
  const recovery = readiness.recovery;
  const currentView = (): BlockView =>
    recovery === readiness.recovery ? viewOverSchema({ filter, sort }, state.descriptionRef.current?.columns) : {};
  const loadedIdentityRef = useRef<{ bridge: DatabaseBridge; tableId: string } | null>(null);
  const appliedQuery = useRef<string>(undefined);
  const query = JSON.stringify([queryKey, loadVersion]);
  const observedRef = useRef<{ bridge: DatabaseBridge; tableId: string; seq: number } | null>(null);

  useEffect(() => {
    const loaded = loadedIdentityRef.current;
    const sameIdentity = loaded?.bridge === bridge && loaded.tableId === tableId;
    state.setPendingRow(null);
    state.setNextCursor(null);
    state.streamAliveRef.current = true;
    if (!sameIdentity) {
      loadedIdentityRef.current = null;
      resetStreamState(state);
    }
    let disposed = false;
    let handle: SubscriptionHandle | null = null;
    const refresh = createBootstrapRefresh();
    const unsubscribe = () => {
      const previous = handle;
      handle = null;
      previous?.unsubscribe();
    };

    const invalidate = () => {
      state.sessionGenRef.current++;
      readiness.settle(false);
      loadTokenRef.current++;
      loadedIdentityRef.current = null;
      refresh.clear();
      resetStreamState(state);
      state.resetHistory();
    };
    const die = (error: unknown) => {
      if (disposed || !state.streamAliveRef.current) return;
      state.streamAliveRef.current = false;
      subGenRef.current++;
      invalidate();
      unsubscribe();
      state.setPhase("broken");
      noteError(error);
    };

    let resuming = false;
    const refetch = async () => {
      state.setSummarySnapshot?.(undefined);
      const token = ++loadTokenRef.current;
      const errorVersion = state.errorRef.current;
      try {
        const snapshot = await snapshotForView(
          bridge,
          tableId,
          wireQuery(currentView()),
          state,
          () => !disposed && token === loadTokenRef.current
        );
        if (disposed || token !== loadTokenRef.current) return;
        loadedIdentityRef.current = { bridge, tableId };
        resuming = false;
        applySnapshotState(state, snapshot);
        recoverReadFailure(state, errorVersion, null);
      } catch (error) {
        if (disposed || token !== loadTokenRef.current) return;
        if (isFatalTableError(error)) return die(error);
        state.setSummarySnapshot?.(null);
        if (resuming || !loadedIdentityRef.current) state.setPhase("broken");
        noteError(error);
        state.readFailureRef.current = { version: state.errorRef.current, cursor: null };
      }
    };
    const bootstrap = async (gap = false): Promise<void> => {
      if (gap && state.namedViews) readiness.recovery++;
      refresh.start();
      const myGen = ++subGenRef.current;
      const current = () => !disposed && myGen === subGenRef.current;
      const token = ++loadTokenRef.current;
      const errorVersion = state.errorRef.current;
      const clearInitialError = loadedIdentityRef.current === null;
      readiness.confirmed = !expectedProjection;
      unsubscribe();
      if (!sameIdentity || gap) state.setPhase("loading");
      try {
        const descriptor = await bridge.describeProtocol();
        if (!current() || token !== loadTokenRef.current) return;
        const negotiated = validateProtocolDescriptor(descriptor, expectedProjection);
        readiness.supportsSummaries = negotiated.has("columnSummariesV1");
        let repair: BlockView | undefined;
        state.setNormalizedView(undefined);
        const snapshot = await bootstrapSnapshotOf({
          expectedProjection,
          bridge,
          tableId,
          filter,
          sort,
          wireQuery,
          currentView,
          descriptionRef: state.descriptionRef,
          setNormalizedView: (view) => {
            repair = view;
          },
          isCurrent: () => current() && token === loadTokenRef.current,
        });
        if (!current() || token !== loadTokenRef.current) return;
        let last = snapshot.page.asOfSeq;
        state.inserts.baseline(last);
        let initial = true;
        // A pending attempt can survive a new watch. Never extend its original retry window.
        readiness.retryHorizonSeconds = Math.min(readiness.retryHorizonSeconds, descriptor.retryHorizonSeconds);
        const accept = () => {
          readiness.settle(true);
          state.setCapabilities(descriptor.capabilities);
          if (!initial) {
            state.bumpBoardVersion();
            state.bumpViewVersion();
            void refetch();
            return;
          }
          initial = false;
          const observed = observedRef.current;
          if (observed?.bridge === bridge && observed.tableId === tableId && last > observed.seq)
            state.bumpViewVersion();
          observedRef.current = { bridge, tableId, seq: last };
          appliedQuery.current = query;
          state.setNormalizedView(repair);
          loadedIdentityRef.current = { bridge, tableId };
          applySnapshotState(state, snapshot, clearInitialError && state.errorRef.current === errorVersion, gap);
          recoverReadFailure(state, errorVersion, null);
          refresh.apply(snapshot);
        };
        const finish = () => {
          if (!current() || !readiness.confirmed || !handle) return;
          refresh.stop();
          if (refresh.takePending()) void refetch();
        };
        if (!expectedProjection) accept();
        const next = bridge.subscribeTable(
          tableId,
          { afterSeq: last },
          {
            ready: (response) => {
              if (!current()) return;
              const protocol = response?.protocol;
              try {
                const confirmed = validateProtocolDescriptor(protocol, expectedProjection);
                if (expectedProjection && descriptor.capabilities.some((capability) => !confirmed.has(capability))) {
                  throw new BridgeError(
                    "protocol_mismatch",
                    "The subscription did not confirm the negotiated capabilities."
                  );
                }
              } catch (error) {
                die(error);
                return;
              }
              readiness.retryHorizonSeconds = Math.min(readiness.retryHorizonSeconds, protocol.retryHorizonSeconds);
              if (!readiness.confirmed) {
                accept();
                finish();
              }
            },
            event: (envelope) => {
              if (!current()) return;
              if (!readiness.confirmed) {
                die(
                  new BridgeError(
                    "protocol_mismatch",
                    "The bridge sent a database event before confirming the projection."
                  )
                );
                return;
              }
              // Monotone sequence numbers cover duplicates even across replay.
              if (envelope.seq <= last) return;
              if (envelope.prevSeq !== last && !(last === 0 && envelope.prevSeq === null)) {
                void bootstrap(true);
                return;
              }
              last = envelope.seq;
              state.inserts.observe(envelope, (rowId) => {
                if (state.pendingRowRef.current?.rowId === rowId) state.setPendingRow(null);
                if ((state.revisionsRef.current.get(rowId)?.asOfSeq ?? 0) <= last)
                  state.revisionsRef.current.delete(rowId);
              });
              state.noteBoardHead(last);
              observedRef.current = { bridge, tableId, seq: last };
              if (envelope.kind === "invalidate" || envelope.events.some((event) => event.type.startsWith("field."))) {
                state.bumpViewVersion();
              }
              void refetch();
            },
            status: (status) => {
              if (!current() || !expectedProjection) return;
              if (status === "closed") {
                die(new BridgeError("unavailable", "The database subscription closed."));
              } else if (status === "connecting" && readiness.confirmed) {
                // Suspend the same session until its codec and capabilities are confirmed again.
                // A fatal handshake or explicit reset still destroys the private history.
                if (state.namedViews) readiness.recovery++;
                resuming = true;
                readiness.settle(false);
                loadTokenRef.current++;
                refresh.clear();
                state.setPhase("loading");
              }
            },
            error: (error) => {
              if (!current()) return;
              if (isFatalTableError(error) || !readiness.confirmed) die(error);
              else noteError(error);
            },
            reset: ({ code }) => {
              if (!current()) return;
              if (expectedProjection && code === "permission_lost")
                die(new BridgeError("forbidden", "Table access was revoked."));
              else reset();
            },
          }
        );
        // Synchronous callbacks can invalidate the attempt before registration returns.
        if (!current()) next.unsubscribe();
        else {
          handle = next;
          finish();
        }
      } catch (error) {
        if (!current()) return;
        refresh.stop();
        if (isFatalTableError(error) || expectedProjection) return die(error);
        state.setPhase("broken");
        noteError(error);
        state.readFailureRef.current = { version: state.errorRef.current, cursor: null };
      }
    };

    const reset = (preserveSession = false) => {
      if (disposed || !state.streamAliveRef.current) return;
      if (state.namedViews) readiness.recovery++;
      if (preserveSession) resetStreamState(state);
      else {
        invalidate();
        state.errorRef.current++;
        state.setError(null);
        state.setErrorCode(null);
        state.readFailureRef.current = null;
      }
      state.setPhase("loading");
      void bootstrap();
    };
    ctx.controls.current = { die, reset, deferRefresh: refresh.defer };
    void bootstrap();
    return () => {
      ctx.controls.current = null;
      disposed = true;
      readiness.confirmed = false;
      loadTokenRef.current++;
      unsubscribe();
    };
  }, [bridge, tableId, queryKey, loadVersion, expectedProjection]);
  const loaded = loadedIdentityRef.current;
  const hasCurrentTable = loaded?.bridge === bridge && loaded.tableId === tableId;
  return { hasCurrentTable, refreshing: hasCurrentTable && appliedQuery.current !== query };
}

export { applySnapshotState, useTableStream };
export type { TableStreamContext, TableStreamState };
