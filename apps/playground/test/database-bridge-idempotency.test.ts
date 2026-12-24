/** The in-memory reference bridge's conformance — the idempotency — the operation id's stand. */
import type { BatchOp } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { codeOf, ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

describe("the idempotency — the operation id's stand", () => {
  it("the same operationId + the same body returns the stored receipt (no second effect)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, rowIds, nameColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    const body: { ops: BatchOp[] } = { ops: [{ op: "create", row: { [nameColumnId]: "Twin" }, beforeRowId: null }] };
    const first = await bridge.batchRows(tableId, body, ctx(operationId));
    const second = await bridge.batchRows(tableId, body, ctx(operationId));
    expect(second).toEqual(first);
    // No second effect: the row count stands.
    const snapshot = await bridge.snapshotTable(tableId, {});
    expect(snapshot.page.rows.length).toBe(rowIds.length + 1);
    // The reconciliation: the lost response stands the committed receipt.
    const status = await bridge.getOperationStatus(operationId);
    expect(status.state).toBe("committed");
    if (status.state === "committed") expect(status.receipt).toEqual(first);
  });

  it("commits the receipt before live delivery so an identical reentrant create has no second effect", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const mutation = ctx();
    const body: { ops: BatchOp[] } = { ops: [{ op: "create", row: { [nameColumnId]: "Twin" } }] };
    const observer = recordingObserver();
    const retryFromObserver = () =>
      Promise.allSettled([bridge.getOperationStatus(mutation.operationId), bridge.batchRows(tableId, body, mutation)]);
    let reentry: ReturnType<typeof retryFromObserver> | undefined;
    const handle = bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...observer,
        event(envelope) {
          observer.event(envelope);
          if (observer.envelopes.length === 1) reentry = retryFromObserver();
        },
      }
    );

    const pending = bridge.batchRows(tableId, body, mutation);
    expect(reentry).toBeDefined();
    const [receipt, observed] = await Promise.all([pending, reentry]);
    handle.unsubscribe();

    expect(observed).toEqual([
      { status: "fulfilled", value: { state: "committed", receipt } },
      { status: "fulfilled", value: receipt },
    ]);
    const after = await bridge.snapshotTable(tableId, {});
    expect(after.page.rows).toHaveLength(before.page.rows.length + 1);
    expect(after.page.asOfSeq).toBe(before.page.asOfSeq + 1);
    expect(observer.envelopes).toHaveLength(1);
    expect(observer.envelopes[0]).toMatchObject({ seq: after.page.asOfSeq, receipt });
  });

  it("keeps the row and its receipt committed when a live observer throws", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const mutation = ctx();
    const body: { ops: BatchOp[] } = { ops: [{ op: "create", row: { [nameColumnId]: "Committed" } }] };
    const observer = recordingObserver();
    const failure = new Error("Observer failed");
    const handle = bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...observer,
        event(envelope) {
          observer.event(envelope);
          throw failure;
        },
      }
    );

    await expect(bridge.batchRows(tableId, body, mutation)).rejects.toMatchObject({
      code: "unavailable",
      message: "The request failed.",
    });
    handle.unsubscribe();

    const status = await bridge.getOperationStatus(mutation.operationId);
    expect(status.state).toBe("committed");
    const retry = await bridge.batchRows(tableId, body, mutation);
    expect(status).toEqual({ state: "committed", receipt: retry });
    expect(observer.envelopes).toHaveLength(1);
    expect(observer.envelopes[0]).toMatchObject({ receipt: retry });
    const after = await bridge.snapshotTable(tableId, {});
    expect(after.page.asOfSeq).toBe(before.page.asOfSeq + 1);
    expect(after.page.rows).toHaveLength(before.page.rows.length + 1);
  });

  it("the same operationId with a different body rejects with the idempotency_conflict", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, rowIds, nameColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [nameColumnId]: "A" }, beforeRowId: null }] },
      ctx(operationId)
    );
    const conflict = await bridge
      .batchRows(
        tableId,
        { ops: [{ op: "create", row: { [nameColumnId]: "B" }, beforeRowId: null }] },
        ctx(operationId)
      )
      .catch((error: unknown) => error);
    expect(codeOf(conflict)).toBe("idempotency_conflict");
    // The second body was never executed.
    const snapshot = await bridge.snapshotTable(tableId, {});
    expect(snapshot.page.rows.length).toBe(rowIds.length + 1);
  });

  it("the operation past the retention rejects with the idempotency_expired (never re-executed)", async () => {
    const bridge = createMemoryDatabaseBridge({ operationRetentionSeconds: 0 });
    const { tableId, rowIds, nameColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    const body: { ops: BatchOp[] } = { ops: [{ op: "create", row: { [nameColumnId]: "Late" }, beforeRowId: null }] };
    await bridge.batchRows(tableId, body, ctx(operationId));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const expired = await bridge.batchRows(tableId, body, ctx(operationId)).catch((error: unknown) => error);
    expect(codeOf(expired)).toBe("idempotency_expired");
    // The sticky tombstone: a LATER retry of the same id stands the same
    // stand (the deleted-entry stand would re-execute the operation — a
    // second effect).
    const again = await bridge.batchRows(tableId, body, ctx(operationId)).catch((error: unknown) => error);
    expect(codeOf(again)).toBe("idempotency_expired");
    const snapshot = await bridge.snapshotTable(tableId, {});
    expect(snapshot.page.rows.length).toBe(rowIds.length + 1);
    const unknown = await bridge.getOperationStatus(operationId).catch((error: unknown) => error);
    expect(codeOf(unknown)).toBe("operation_unknown");
  });

  it("replays a system column creation before validating the occupied role", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    const mutation = ctx();
    const body = { column: { name: "ID", type: "text", position: 0, nullable: false, system: "id" } } as const;
    const first = await bridge.createColumn(tableId, body, mutation);
    await expect(bridge.createColumn(tableId, body, mutation)).resolves.toEqual(first);
    await expect(
      bridge.createColumn(tableId, { column: { ...body.column, name: "Row ID" } }, mutation)
    ).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(bridge.createColumn(tableId, body, ctx())).rejects.toMatchObject({ code: "validation" });
    expect((await bridge.describeTable(tableId)).columns.filter((column) => column.system === "id")).toEqual([
      first.result,
    ]);
  });

  it("the replay of a committed deleteColumn stands the stored receipt (not the not_found)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    const first = await bridge.deleteColumn(tableId, ageColumnId, ctx(operationId));
    // The lost response stand: the replay (the same id, the same body)
    // returns the stored receipt — the column stands gone, the state
    // check must not reject the replay with the not_found.
    const replay = await bridge.deleteColumn(tableId, ageColumnId, ctx(operationId));
    expect(replay).toEqual(first);
  });

  it("the replay of a committed updateColumn after the column's deletion stands the stored receipt (not the invalid_column)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    const first = await bridge.updateColumn(tableId, ageColumnId, { name: "Years" }, ctx(operationId));
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    // The lost response stand: the replay (the same id, the same body)
    // returns the stored receipt — the column lookup stands the fresh
    // execution only, never a state check over the replay.
    const replay = await bridge.updateColumn(tableId, ageColumnId, { name: "Years" }, ctx(operationId));
    expect(replay).toEqual(first);
  });

  it("the updateColumn replay with a different body after the column's deletion rejects with the idempotency_conflict", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId } = await seedTable(bridge);
    const operationId = crypto.randomUUID();
    await bridge.updateColumn(tableId, ageColumnId, { name: "Years" }, ctx(operationId));
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    // The conflict check precedes the state check: the different body
    // stands the conflict, not the invalid_column of the gone column.
    const conflict = await bridge
      .updateColumn(tableId, ageColumnId, { name: "Age (years)" }, ctx(operationId))
      .catch((error: unknown) => error);
    expect(codeOf(conflict)).toBe("idempotency_conflict");
  });

  it("a fresh updateColumn over the deleted column stands the invalid_column (a new operationId)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId } = await seedTable(bridge);
    await bridge.updateColumn(tableId, ageColumnId, { name: "Years" }, ctx());
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    // The fresh execution over the gone column stands the invalid_column
    // (the state check inside the closure — only the replay stands the
    // stored receipt).
    const fresh = await bridge
      .updateColumn(tableId, ageColumnId, { name: "Years" }, ctx())
      .catch((error: unknown) => error);
    expect(codeOf(fresh)).toBe("invalid_column");
  });

  it("the unknown operationId stands the operation_unknown (never a new mutation)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const unknown = await bridge.getOperationStatus(crypto.randomUUID()).catch((error: unknown) => error);
    expect(codeOf(unknown)).toBe("operation_unknown");
  });
});
