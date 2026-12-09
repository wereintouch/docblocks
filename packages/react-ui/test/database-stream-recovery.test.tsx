// @vitest-environment jsdom
// The event's refetch over a failed read: the transient refusal stands the
// current request's error (the page keeps the last read over the note), the
// retry's re-read is the recovery (the re-mutation's stand is absent), the
// stale duplicate's redelivery stands the drop (no second refetch), and the
// superseded read's late outcome stands dropped over the fresh request (the
// token's guard — the late success, the late forbidden).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { act } from "react";

import type {
  DatabaseBridge,
  MutationContext,
  PageQuery,
  SubscriptionObserver,
  TableEvent,
  TableSnapshot,
} from "../src/database/bridge";
import { BridgeError } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx, deferred, flush, namesOf, seed } from "./database-stream-recovery.helpers";

describe("the event's refetch over a failed read", () => {
  it("a transient refusal stands the error (the page holds, the stale redelivery stands the drop, the retry re-reads without mutation)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    let snapshotCalls = 0;
    let writes = 0;
    let observer: SubscriptionObserver | null = null;
    let captured: TableEvent | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        snapshotCalls += 1;
        // The event's refetch stands the transient refusal (the bootstrap's
        // + the retry's reads stand).
        if (snapshotCalls === 2) throw new BridgeError("transient", "The read timed out.");
        return real.snapshotTable(tableId, query);
      },
      batchRows: async (
        tableId: string,
        input: Parameters<DatabaseBridge["batchRows"]>[1],
        context: MutationContext
      ) => {
        writes += 1;
        return real.batchRows(tableId, input, context);
      },
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        observer = sub;
        return real.subscribeTable(tableId, input, {
          ...sub,
          event: (envelope: TableEvent) => {
            captured = envelope;
            sub.event(envelope);
          },
        });
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Alice", "Bob"]);

    // The peer's write: the event stands the refetch — the read's refusal.
    await wrapped.batchRows(
      seeded.tableId,
      { ops: [{ op: "create", row: { [seeded.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
    await waitFor(() => expect(result.current.error).toBe("The read timed out."));
    // The current request's error stands the note over the page's hold (the
    // stale rows stand, the machine code stands the hook's stand).
    expect(result.current.errorCode).toBe("transient");
    expect(result.current.phase).toBe("ready");
    expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Alice", "Bob"]);
    expect(snapshotCalls).toBe(2);

    // The at-least-once redelivery of the SAME envelope: the dedup stands the
    // drop — no second refetch over the stale frame.
    const envelope = captured;
    if (envelope === null) throw new Error("the envelope was not captured");
    act(() => {
      observer!.event(envelope);
    });
    await flush();
    expect(snapshotCalls).toBe(2);
    expect(result.current.error).toBe("The read timed out.");

    // The retry stands the re-read (the bootstrap's fresh snapshot) — the
    // re-mutation's stand is absent.
    const writesBeforeRetry = writes;
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Alice", "Bob", "Carol"]));
    expect(result.current.phase).toBe("ready");
    expect(result.current.error).toBeNull();
    expect(result.current.errorCode).toBeNull();
    expect(writes).toBe(writesBeforeRetry);
  });

  it("the late success of a superseded refetch stands dropped (the token's guard)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    let snapshotCalls = 0;
    let gated: TableSnapshot | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        snapshotCalls += 1;
        if (snapshotCalls === 2) {
          // The first refetch's read stands early (over the create), the
          // delivery stands late.
          gated = await real.snapshotTable(tableId, query);
          await gate;
          return gated;
        }
        return real.snapshotTable(tableId, query);
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    // Event 1 (the create): the refetch's read stands gated.
    await real.batchRows(
      seeded.tableId,
      { ops: [{ op: "create", row: { [seeded.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
    await waitFor(() => expect(snapshotCalls).toBe(2));
    // Event 2 (the delete): the fresh refetch stands the read over the fresh
    // state.
    await real.batchRows(seeded.tableId, { ops: [{ op: "delete", rowId: seeded.rowIds[0]! }] }, ctx());
    await waitFor(() => expect(snapshotCalls).toBe(3));
    await waitFor(() => expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Bob", "Carol"]));

    // The first read's late success (the snapshot over the create): the
    // token's supersession stands the drop — the deleted row stands no
    // resurrection.
    release();
    await flush();
    expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Bob", "Carol"]);
    expect(result.current.phase).toBe("ready");
    expect(result.current.error).toBeNull();
    expect(gated).not.toBeNull();
  });

  it("the late forbidden of a superseded refetch stands dropped (no death over the fresh session)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    let release!: (error: BridgeError) => void;
    const gate = new Promise<void>((_resolve, reject) => {
      release = (error: BridgeError) => reject(error);
    });
    let snapshotCalls = 0;
    const wrapped: DatabaseBridge = {
      ...real,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        snapshotCalls += 1;
        if (snapshotCalls === 2) {
          await gate;
          throw new BridgeError("forbidden", "The access to the table was revoked.");
        }
        return real.snapshotTable(tableId, query);
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    // Event 1 (the create): the refetch's read stands gated.
    await real.batchRows(
      seeded.tableId,
      { ops: [{ op: "create", row: { [seeded.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
    await waitFor(() => expect(snapshotCalls).toBe(2));
    // Event 2 (the delete): the fresh refetch stands the read over the fresh
    // state.
    await real.batchRows(seeded.tableId, { ops: [{ op: "delete", rowId: seeded.rowIds[0]! }] }, ctx());
    await waitFor(() => expect(snapshotCalls).toBe(3));
    await waitFor(() => expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Bob", "Carol"]));

    // The first read's late refusal: the token's supersession stands the
    // drop — the fatal code over the stale request kills no fresh session.
    release(new BridgeError("forbidden", "The access to the table was revoked."));
    await flush();
    expect(result.current.phase).toBe("ready");
    expect(namesOf(result.current.rows, seeded.nameColumnId)).toEqual(["Bob", "Carol"]);
    expect(result.current.error).toBeNull();
    expect(result.current.errorCode).toBeNull();
  });
});
