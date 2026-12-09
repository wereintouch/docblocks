// The shared boilerplate over the database-stream's recovery's split set:
// the memory bridge's seed (the Name's column + the two rows), the write's
// context, the gated's promise (the delayed response's + the reset's
// interval's stand), the frames' settle, the invalidate's envelope (the
// stale delivery's stand), the polling's settle, the rows' names, and the
// wrapped memory bridge (the snapshot's per-call hook — the gate's or the
// refusal's stand — + the subscription's capture + the unsubscribe's count).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";

import { act } from "react";

import type {
  DatabaseBridge,
  MutationContext,
  PageQuery,
  SubscriptionObserver,
  TableEvent,
} from "../src/database/bridge";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

function ctx(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

/** Seeds the table (the Name column + two rows). */
async function seed(bridge: ReturnType<typeof createMemoryDatabaseBridge>) {
  const table = await bridge.createTable({ name: "People" }, ctx());
  const column = await bridge.createColumn(
    table.result.id,
    { column: { name: "Name", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const rowIds: string[] = [];
  for (const name of ["Alice", "Bob"]) {
    const receipt = await bridge.batchRows(
      table.result.id,
      { ops: [{ op: "create", row: { [column.result.id]: name }, beforeRowId: null }] },
      ctx()
    );
    rowIds.push(receipt.result.rows[0]!.id);
  }
  return { tableId: table.result.id, nameColumnId: column.result.id, rowIds };
}

/** A gated promise (the delayed response's / the interval's stand). */
function deferred(): { gate: Promise<void>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

/** The invalidate envelope (the stale delivery's stand). */
function invalidateOf(tableId: string, seq: number, prevSeq: number): TableEvent {
  return {
    tableId,
    seq,
    prevSeq,
    txId: "tx-reset",
    kind: "invalidate",
    originSessionId: null,
    operationId: null,
    receipt: null,
    events: [],
  };
}

/** Settles the async frames. */
async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

/** Polls the condition over the settled frames (the bridge's async reads). */
async function until(condition: () => unknown | Promise<unknown>, label: string): Promise<void> {
  const deadline = Date.now() + 3000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

const namesOf = (rows: { cells: Record<string, unknown> }[], columnId: string): string[] =>
  rows.map((row) => String(row.cells[columnId]));

/**
 * Wraps the memory bridge: every `snapshotTable` call stands the
 * `onSnapshot` hook first (the gate's or the refusal's stand — the hook
 * may await the release and may throw the bridge's error), and the
 * `subscribeTable` observers stand captured with the unsubscribe's calls
 * counted.
 */
function wrapMemoryBridge(
  real: ReturnType<typeof createMemoryDatabaseBridge>,
  onSnapshot: (call: number) => void | Promise<void>
): {
  bridge: DatabaseBridge;
  observers: SubscriptionObserver[];
  snapshotCalls: number;
  unsubs: number;
} {
  let snapshotCalls = 0;
  let unsubs = 0;
  const observers: SubscriptionObserver[] = [];
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async (tableId: string, query: PageQuery) => {
      snapshotCalls += 1;
      await onSnapshot(snapshotCalls);
      return real.snapshotTable(tableId, query);
    },
    subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
      observers.push(sub);
      const handle = real.subscribeTable(tableId, input, sub);
      return {
        unsubscribe: () => {
          unsubs += 1;
          handle.unsubscribe();
        },
      };
    },
  } as unknown as DatabaseBridge;
  return {
    bridge,
    observers,
    get snapshotCalls(): number {
      return snapshotCalls;
    },
    get unsubs(): number {
      return unsubs;
    },
  };
}

export { CREATED_AT, ctx, deferred, flush, invalidateOf, namesOf, seed, until, wrapMemoryBridge };
