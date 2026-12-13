/** Shared bridge state, mutation commits, and post-commit live delivery. */
import type {
  DomainEvent,
  MutationContext,
  MutationReceipt,
  ProtocolDescriptor,
  SubscriptionObserver,
  TableEvent,
} from "docblocks-react-ui";
import { BridgeError, toBridgeError } from "docblocks-react-ui";

import {
  DEFAULT_OPERATION_RETENTION_SECONDS,
  DEFAULT_REPLAY_WINDOW,
  DEFAULT_RETRY_HORIZON_SECONDS,
  DEFAULT_TOMBSTONE_RETENTION_MS,
  MAX_BATCH_OPS,
  MAX_FILTER_DEPTH,
  MAX_FILTER_TERMS,
  MAX_FRAME_BYTES,
  MAX_PAGE_SIZE,
  MAX_REQUEST_BYTES,
  MAX_SUBSCRIPTIONS,
  PROTOCOL_CAPABILITIES,
} from "./constants";
import { queryFingerprintOf, randomKeyBytes } from "./cursor";
import { createMemoryHistory } from "./history";
import type { MemoryHistory } from "./history";
import type { MemoryBridgeOptions, MemoryIdempotencyEntry, MemoryTable } from "./models";
import { restoreTables } from "./persistence";
import { projectionSchema } from "./projection";
import { newTxId } from "./rows";
import { clone } from "./utils";

type StageCommit = <T>(
  table: MemoryTable,
  result: T,
  revisions: Record<string, string>,
  events: DomainEvent[],
  rebalanced?: boolean,
  receiptless?: boolean,
  sessionId?: string
) => MutationReceipt<T>;

/** Shared bridge state and mutation primitives. */
interface MemoryBridgeCore {
  tables: Map<string, MemoryTable>;
  subscribers: Map<string, Set<SubscriptionObserver>>;
  idempotency: Map<string, MemoryIdempotencyEntry>;
  cursorKey: Uint8Array;
  originSessionId: string;
  operationRetentionMs: number;
  replayWindow: number;
  tombstoneRetentionMs: number;
  descriptor: ProtocolDescriptor;
  history: MemoryHistory;
  tableOf(tableId: string): MemoryTable;
  idempotent<T>(
    ctx: MutationContext,
    fingerprint: string,
    execute: (stageCommit: StageCommit) => MutationReceipt<T>,
    sessionId?: string
  ): MutationReceipt<T>;
  fingerprintOf(kind: string, payload: Record<string, unknown>): string;
}

// A no-op has no outbox entry from which to recover its table at commit.
const noopTables = new WeakMap<MutationReceipt<unknown>, MemoryTable>();
function noOpReceipt<T>(ctx: MutationContext, table: MemoryTable, result: T): MutationReceipt<T> {
  const receipt = {
    operationId: ctx.operationId,
    txId: newTxId(),
    committedSeq: table.headSeq,
    result: clone(result),
    revisions: {},
  };
  noopTables.set(receipt, table);
  return receipt;
}

function buildCore(options: MemoryBridgeOptions = {}): MemoryBridgeCore {
  const operationRetentionSeconds = options.operationRetentionSeconds ?? DEFAULT_OPERATION_RETENTION_SECONDS;
  const operationRetentionMs = operationRetentionSeconds * 1000;
  const retryHorizonSeconds = options.retryHorizonSeconds ?? DEFAULT_RETRY_HORIZON_SECONDS;
  const tombstoneRetentionMs = options.tombstoneRetentionMs ?? DEFAULT_TOMBSTONE_RETENTION_MS;
  const replayWindow = options.replayWindow ?? DEFAULT_REPLAY_WINDOW;

  /** Cursor signatures are local to the backing store. */
  const cursorKey: Uint8Array =
    options.cursorKey !== undefined ? new TextEncoder().encode(options.cursorKey) : randomKeyBytes();

  const tables = options.snapshot
    ? restoreTables(options.snapshot, options.onRestoreError)
    : new Map<string, MemoryTable>();
  const subscribers = new Map<string, Set<SubscriptionObserver>>();
  const idempotency = new Map<string, MemoryIdempotencyEntry>();
  let pendingEnvelopes: TableEvent[] | undefined;
  const deliveryQueue: { envelope: TableEvent; recipients: SubscriptionObserver[] }[] = [];
  let delivering = false;
  /** The instance's session id (the envelope's `originSessionId` stand —
   *  the per-connection id the consumer assigns). */
  const originSessionId = `session-${Math.random().toString(36).slice(2, 10)}`;

  const descriptor: ProtocolDescriptor = {
    protocolVersion: 2,
    capabilities: PROTOCOL_CAPABILITIES,
    limits: {
      maxFilterDepth: MAX_FILTER_DEPTH,
      maxFilterTerms: MAX_FILTER_TERMS,
      maxPageSize: MAX_PAGE_SIZE,
      maxBatchOps: MAX_BATCH_OPS,
      maxRequestBytes: MAX_REQUEST_BYTES,
      maxFrameBytes: MAX_FRAME_BYTES,
      maxSubscriptions: MAX_SUBSCRIPTIONS,
    },
    operationRetentionSeconds,
    retryHorizonSeconds,
  };

  function tableOf(tableId: string): MemoryTable {
    const table = tables.get(tableId);
    if (table === undefined) throw new BridgeError("not_found", "Table not found.");
    return table;
  }

  function notify(envelope: TableEvent, recipients: SubscriptionObserver[]): void {
    const set = subscribers.get(envelope.tableId);
    if (set === undefined) return;
    let failure: unknown;
    let failed = false;
    for (const observer of recipients) {
      if (!set.has(observer)) continue;
      try {
        observer.event(clone(envelope));
      } catch (error) {
        if (!failed) failure = toBridgeError(error);
        failed = true;
      }
    }
    if (failed) throw failure;
  }

  function deliver(envelopes: TableEvent[], operationId: string): void {
    // A listener joining after commit gets the queued event through subscription replay.
    for (const envelope of envelopes) {
      deliveryQueue.push({ envelope, recipients: [...(subscribers.get(envelope.tableId) ?? [])] });
    }
    if (delivering) return;
    delivering = true;
    let failure: unknown;
    let failed = false;
    try {
      while (deliveryQueue.length > 0) {
        const { envelope, recipients } = deliveryQueue.shift()!;
        try {
          notify(envelope, recipients);
        } catch (error) {
          // A deferred operation has already returned; its observer errors cannot reject this caller.
          if (envelope.operationId === operationId) {
            if (!failed) failure = error;
            failed = true;
          }
        }
      }
    } finally {
      delivering = false;
    }
    if (failed) throw failure;
  }

  /** Append to the replay outbox and stage the envelope for post-commit delivery. */
  function stageEnvelope<T>(
    envelopes: TableEvent[],
    operationId: string,
    table: MemoryTable,
    result: T,
    revisions: Record<string, string>,
    events: DomainEvent[],
    rebalanced = false,
    receiptless = false,
    sessionId = originSessionId
  ): MutationReceipt<T> {
    table.headSeq += 1;
    const seq = table.headSeq;
    const previous = table.envelopes[table.envelopes.length - 1];
    const txId = newTxId();
    const receipt: MutationReceipt<T> = {
      operationId,
      txId,
      committedSeq: seq,
      result: clone(result),
      revisions: clone(revisions),
    };
    const base = {
      tableId: table.id,
      seq,
      prevSeq: previous !== undefined ? previous.seq : null,
      txId,
      originSessionId: sessionId,
      operationId,
      receipt,
    };
    const envelope: TableEvent = rebalanced
      ? { ...base, receipt: receiptless ? null : receipt, kind: "invalidate", events: [] }
      : { ...base, kind: "commit", events: clone(events) };
    table.envelopes.push(envelope);
    envelopes.push(envelope);
    return receipt;
  }

  /** Retries must match the original body and remain within retention. */
  function replay<T>(ctx: MutationContext, fingerprint: string): MutationReceipt<T> | undefined {
    const entry = idempotency.get(ctx.operationId);
    if (entry !== undefined) {
      // The expiry is sticky (the tombstone stand): an id past the horizon
      // is never re-executed — the entry stands (a deleted entry would let
      // a later retry re-execute the operation), the receipt drops.
      if (entry.receipt === null || Date.now() - entry.committedAt > operationRetentionMs) {
        entry.receipt = null;
        throw new BridgeError(
          "idempotency_expired",
          `The operation "${ctx.operationId}" is outside the retention horizon and is never re-executed.`
        );
      }
      if (entry.fingerprint !== fingerprint) {
        throw new BridgeError(
          "idempotency_conflict",
          `The operation "${ctx.operationId}" was committed with a different body.`
        );
      }
      return clone(entry.receipt) as MutationReceipt<T>;
    }
    return undefined;
  }

  function idempotent<T>(
    ctx: MutationContext,
    fingerprint: string,
    execute: (stageCommit: StageCommit) => MutationReceipt<T>,
    sessionId = originSessionId
  ): MutationReceipt<T> {
    const committed = replay<T>(ctx, fingerprint);
    if (committed !== undefined) return committed;
    const parent = pendingEnvelopes;
    const envelopes: TableEvent[] = [];
    pendingEnvelopes = envelopes;
    let receipt: MutationReceipt<T>;
    try {
      receipt = execute((table, result, revisions, events, rebalance, receiptless, origin = sessionId) =>
        stageEnvelope(envelopes, ctx.operationId, table, result, revisions, events, rebalance, receiptless, origin)
      );
      const frame = envelopes.find((item) => item.txId === receipt.txId);
      const table = frame ? tableOf(frame.tableId) : noopTables.get(receipt)!;
      const schema = projectionSchema(table, frame?.events);
      idempotency.set(ctx.operationId, { fingerprint, receipt, schema, committedAt: Date.now() });
    } finally {
      pendingEnvelopes = parent;
    }
    // Nested commits defer delivery until the outer receipt is stored. The
    // scope is closed before callbacks run, so a reentrant write starts fresh.
    if (parent !== undefined) parent.push(...envelopes);
    else {
      try {
        if (envelopes.length > 0) options.onCommit?.();
      } finally {
        deliver(envelopes, ctx.operationId);
      }
    }
    // The ledger and outbox keep the canonical receipt; callers own their copies.
    return clone(receipt);
  }

  /** The operation body is signed with the instance's cursor key. */
  function fingerprintOf(kind: string, payload: Record<string, unknown>): string {
    return queryFingerprintOf(cursorKey, { kind, ...payload });
  }

  return {
    tables,
    subscribers,
    idempotency,
    cursorKey,
    originSessionId,
    operationRetentionMs,
    replayWindow,
    tombstoneRetentionMs,
    descriptor,
    history: createMemoryHistory({ fingerprintOf, idempotent, tableOf }),
    tableOf,
    idempotent,
    fingerprintOf,
  };
}

export { buildCore, noOpReceipt };
export type { MemoryBridgeCore };
