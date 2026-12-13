/**
 * The in-memory bridge's subscription + the operation status (over the
 * core): the live feed (the replay's coverage stand — the subscription
 * over the snapshot's `afterSeq` replays the envelopes between the read
 * and the subscription, the replay window's expiry stands the forced
 * rebaseline), the idempotency store's visibility (the committed receipt,
 * the sticky expiry's stand), and the reference tombstone GC (invisible —
 * no envelope, no head advance).
 */
import type { OperationStatus, SubscriptionHandle, SubscriptionObserver, TableEvent } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { MAX_SUBSCRIPTIONS } from "./constants";
import type { MemoryBridgeCore } from "./core";
import type { MemoryIdempotencyEntry } from "./models";
import { projectEvent, projectReceipt, requireCompatible } from "./projection";
import { clone } from "./utils";

function retainedReceipt(core: MemoryBridgeCore, entry: MemoryIdempotencyEntry) {
  // Expiry drops the receipt but leaves the operation ID reserved.
  if (Date.now() - entry.committedAt > core.operationRetentionMs) entry.receipt = null;
  return entry.receipt;
}

function replayEnvelope(core: MemoryBridgeCore, envelope: TableEvent): TableEvent {
  if (envelope.receipt !== null) {
    const entry = core.idempotency.get(envelope.receipt.operationId);
    if (entry === undefined || retainedReceipt(core, entry) === null) {
      return { ...envelope, kind: "invalidate", events: [], receipt: null };
    }
  }
  return clone(envelope);
}

function replayTable(core: MemoryBridgeCore, tableId: string, afterSeq: number, exact = false) {
  const table = core.tableOf(tableId);
  return {
    headSeq: table.headSeq,
    protocol: core.descriptor,
    expired: Number.isFinite(core.replayWindow) && afterSeq < table.headSeq - core.replayWindow,
    events: table.envelopes
      .filter((envelope) => envelope.seq > afterSeq)
      .map((envelope) => projectEvent(core, replayEnvelope(core, envelope), exact)),
  };
}

function reportMismatch(observer: SubscriptionObserver, error: unknown): void {
  if (!(error instanceof BridgeError) || error.code !== "protocol_mismatch") throw error;
  try {
    observer.error(error);
  } finally {
    observer.status("closed");
  }
}

function subscribeTable(
  core: MemoryBridgeCore,
  tableId: string,
  input: { afterSeq: number },
  observer: SubscriptionObserver,
  exact = false
): SubscriptionHandle {
  const table = core.tableOf(tableId);
  const noopHandle: SubscriptionHandle = { unsubscribe(): void {} };
  try {
    requireCompatible(table, exact);
  } catch (error) {
    observer.status("connecting");
    reportMismatch(observer, error);
    return noopHandle;
  }
  if (typeof input.afterSeq !== "number" || !Number.isInteger(input.afterSeq) || input.afterSeq < 0) {
    observer.status("connecting");
    observer.error(new BridgeError("validation", "The subscription afterSeq must be a non-negative integer."));
    observer.status("closed");
    return noopHandle;
  }
  if (Number.isFinite(core.replayWindow) && input.afterSeq < table.headSeq - core.replayWindow) {
    observer.status("connecting");
    observer.ready({ afterSeq: input.afterSeq, headSeq: table.headSeq, protocol: core.descriptor });
    observer.status("replaying");
    observer.reset({ code: "replay_expired" });
    observer.status("closed");
    return noopHandle;
  }
  let set = core.subscribers.get(tableId);
  if (set === undefined) {
    set = new Set();
    core.subscribers.set(tableId, set);
  }
  if (set.size >= MAX_SUBSCRIPTIONS) {
    observer.status("connecting");
    observer.error(
      new BridgeError("limit_exceeded", `The table's live subscriptions reach the limit of ${MAX_SUBSCRIPTIONS}.`)
    );
    observer.status("closed");
    return noopHandle;
  }
  let closed = false;
  const detach = () => {
    closed = true;
    set.delete(registration);
  };
  let lastSeq = input.afterSeq;
  function deliver(frame: TableEvent) {
    if (frame.seq <= lastSeq) return;
    let projected: TableEvent;
    try {
      projected = projectEvent(core, frame, exact);
    } catch (error) {
      // A terminal callback may synchronously trigger another commit.
      detach();
      reportMismatch(observer, error);
      return;
    }
    lastSeq = projected.seq;
    observer.event(projected);
  }
  // The outbox includes writes made by ready/replay callbacks. Until it
  // has been drained, a live callback would duplicate or reorder them.
  let live = false;
  const registration: SubscriptionObserver = {
    ...observer,
    event(frame) {
      if (live && !closed) deliver(frame);
    },
  };
  const handle: SubscriptionHandle = {
    unsubscribe(): void {
      if (closed) return;
      detach();
      observer.status("closed");
    },
  };
  set.add(registration);
  try {
    observer.status("connecting");
    if (closed) return handle;
    observer.ready({ afterSeq: input.afterSeq, headSeq: table.headSeq, protocol: core.descriptor });
    if (!closed && input.afterSeq < table.headSeq) {
      observer.status("replaying");
      for (let i = 0; !closed && i < table.envelopes.length; i++) {
        const envelope = table.envelopes[i]!;
        if (envelope.seq > input.afterSeq) deliver(replayEnvelope(core, envelope));
      }
    }
    live = true;
    if (!closed) observer.status("live");
    return handle;
  } catch (error) {
    detach();
    throw error;
  }
}

async function getOperationStatus(
  core: MemoryBridgeCore,
  operationId: string,
  exact = false
): Promise<OperationStatus> {
  const entry = core.idempotency.get(operationId);
  if (entry === undefined) {
    throw new BridgeError("operation_unknown", `The operation "${operationId}" is unknown.`);
  }
  const receipt = retainedReceipt(core, entry);
  if (receipt === null) {
    throw new BridgeError("operation_unknown", `The operation "${operationId}" is outside the retention horizon.`);
  }
  return { state: "committed", receipt: projectReceipt(core, clone(receipt), exact) };
}

function gcTable(core: MemoryBridgeCore, tableId: string): void {
  const table = core.tableOf(tableId);
  const deadline = Date.now() - core.tombstoneRetentionMs;
  const before = table.rows.length;
  table.rows = table.rows.filter((row) => row.deletedAt === null || row.deletedAt > deadline);
  if (table.rows.length === before) return;
  // The GC is invisible by design: no envelope, no head advance — the
  // public stream stands unchanged and a restore of a GC'd row stands
  // the safe `not_found`.
}

export { getOperationStatus, gcTable, replayTable, subscribeTable };
