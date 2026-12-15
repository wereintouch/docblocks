import { isBridgeError, validateProtocolDescriptor } from "../bridge";
import type { DatabaseBridge, DatabaseProjection, SubscriptionHandle } from "../bridge";

interface RefCatalogRefresh {
  read: (signal: AbortSignal, approval?: AbortSignal) => Promise<void>;
  unavailable: (blocking: boolean, denied?: boolean) => void;
}

function isProtocolMismatch(error: unknown): boolean {
  return isBridgeError(error) && error.code === "protocol_mismatch";
}

function denied(error: unknown): boolean {
  return isBridgeError(error) && (error.code === "not_found" || error.code === "forbidden");
}

/** Keeps one reference catalog live over its own snapshot and replay cursor. */
function subscribeRefTable(
  bridge: DatabaseBridge,
  tableId: string,
  expectedProjection: DatabaseProjection | undefined,
  catalog: RefCatalogRefresh
): () => void {
  const projected = expectedProjection !== undefined;
  let live = true;
  let stop: ((blocking?: boolean, inaccessible?: boolean) => void) | undefined;
  let inFlight: { controller: AbortController; pending: boolean } | undefined;
  let approval: AbortController | undefined;

  function blockCatalog(inaccessible = false) {
    // Revoke approval before publishing state: async edits may resume before React renders.
    approval?.abort();
    approval = undefined;
    if (live) catalog.unavailable(true, inaccessible);
  }

  function cancelLoad() {
    inFlight?.controller.abort();
    inFlight = undefined;
  }

  function refresh() {
    if (inFlight !== undefined) {
      inFlight.pending = true;
      return;
    }
    const flight = { controller: new AbortController(), pending: false };
    inFlight = flight;
    const { signal } = flight.controller;
    // Coalesce a burst into the active read and one trailing refresh.
    void (async () => {
      do {
        flight.pending = false;
        try {
          if (projected) approval ??= new AbortController();
          await catalog.read(signal, approval?.signal);
        } catch (error) {
          if (signal.aborted) return;
          if (isProtocolMismatch(error) || denied(error)) {
            if (stop) stop(true, denied(error));
            else {
              cancelLoad();
              blockCatalog(denied(error));
            }
            return;
          }
          if (projected) blockCatalog();
          else catalog.unavailable(false);
        }
      } while (!signal.aborted && flight.pending);
      if (inFlight === flight) inFlight = undefined;
    })();
  }

  async function open(): Promise<void> {
    let handle: SubscriptionHandle | undefined;
    let stopped = false;
    let confirmed = !projected;
    const active = () => live && !stopped;
    const pause = (inaccessible = false) => {
      confirmed = false;
      cancelLoad();
      blockCatalog(inaccessible);
    };
    const close = (blocking = projected, inaccessible = false) => {
      if (stopped) return;
      stopped = true;
      stop = undefined;
      if (blocking) pause(inaccessible);
      handle?.unsubscribe();
    };
    stop = close;
    try {
      // Before ready, the projected snapshot supplies only the replay cursor.
      const snapshot = await bridge.snapshotTable(tableId, {});
      if (!active()) return;
      handle = bridge.subscribeTable(
        tableId,
        { afterSeq: snapshot.page.asOfSeq },
        {
          ready: ({ protocol }) => {
            if (!active() || !projected) return;
            try {
              validateProtocolDescriptor(protocol, expectedProjection);
            } catch {
              close();
              return;
            }
            if (confirmed) return;
            confirmed = true;
            if (handle !== undefined) refresh();
          },
          event: () => {
            if (!active()) return;
            if (!confirmed) close();
            else if (!projected || handle !== undefined) refresh();
          },
          status: (status) => {
            if (active() && projected && (status === "connecting" || status === "closed")) pause();
          },
          error: (error) => {
            if (active() && (denied(error) || isProtocolMismatch(error) || (projected && handle === undefined))) {
              close(true, denied(error));
            }
          },
          reset: ({ code }) => {
            if (!active()) return;
            if (code === "permission_lost") return close(true, true);
            close();
            void open();
          },
        }
      );
    } catch (error) {
      // Classic reads are independent of bootstrap unless the protocol is incompatible.
      close(projected || isProtocolMismatch(error) || denied(error), denied(error));
      return;
    }
    // Synchronous observer callbacks may have already stopped this attempt.
    if (stopped) handle.unsubscribe();
    else if (projected && confirmed) refresh();
  }

  if (!projected) refresh();
  void open();
  return () => {
    live = false;
    cancelLoad();
    stop?.();
  };
}

export { subscribeRefTable };
