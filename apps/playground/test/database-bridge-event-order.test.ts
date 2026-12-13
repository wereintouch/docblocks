import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

describe("live event ordering", () => {
  it("delivers reentrant commits to every subscriber in sequence after storing their receipts", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const first = ctx();
    const second = ctx();
    const firstObserver = recordingObserver();
    const secondObserver = recordingObserver();
    let nested: ReturnType<typeof bridge.batchRows> | undefined;
    const statuses: ReturnType<typeof bridge.getOperationStatus>[] = [];
    bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...firstObserver,
        event(envelope) {
          firstObserver.event(envelope);
          if (envelope.operationId !== null) statuses.push(bridge.getOperationStatus(envelope.operationId));
          if (envelope.operationId === first.operationId) {
            nested = bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "Second" } }] }, second);
          }
        },
      }
    );
    bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, secondObserver);

    const receipt = await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [nameColumnId]: "First" } }] },
      first
    );
    expect(nested).toBeDefined();
    const nestedReceipt = await nested;
    expect(secondObserver.envelopes.map(({ seq, prevSeq, operationId }) => ({ seq, prevSeq, operationId }))).toEqual([
      { seq: receipt.committedSeq, prevSeq: before.page.asOfSeq, operationId: first.operationId },
      { seq: nestedReceipt!.committedSeq, prevSeq: receipt.committedSeq, operationId: second.operationId },
    ]);
    expect(await Promise.all(statuses)).toEqual([
      { state: "committed", receipt },
      { state: "committed", receipt: nestedReceipt },
    ]);
  });

  it("replays queued events to a new observer without redelivering older entries after the head", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const { page } = await bridge.snapshotTable(tableId, {});
    const outer = ctx();
    const newObserver = recordingObserver();
    const write = (value: string) => ({ ops: [{ op: "create" as const, row: { [nameColumnId]: value } }] });
    const nested: ReturnType<typeof bridge.batchRows>[] = [];
    bridge.subscribeTable(
      tableId,
      { afterSeq: page.asOfSeq },
      {
        ...recordingObserver(),
        event(envelope) {
          if (envelope.operationId !== outer.operationId) return;
          nested.push(
            bridge.batchRows(tableId, write("Second"), ctx()),
            bridge.batchRows(tableId, write("Third"), ctx())
          );
          bridge.subscribeTable(tableId, { afterSeq: page.asOfSeq }, newObserver);
        },
      }
    );
    await bridge.batchRows(tableId, write("First"), outer);
    await Promise.all(nested);
    expect(newObserver.envelopes.map(({ seq }) => seq)).toEqual([1, 2, 3].map((n) => page.asOfSeq + n));
  });

  it("drains a reentrant commit after a subscriber throws and accepts later writes", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const first = ctx();
    const second = ctx();
    const observer = recordingObserver();
    let nested: ReturnType<typeof bridge.batchRows> | undefined;
    const failing = bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...recordingObserver(),
        event(envelope) {
          if (envelope.operationId === first.operationId) {
            nested = bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "Nested" } }] }, second);
            throw new Error("Observer failed");
          }
        },
      }
    );
    bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);
    await expect(
      bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "First" } }] }, first)
    ).rejects.toMatchObject({ code: "unavailable", message: "The request failed." });
    expect(nested).toBeDefined();
    const nestedReceipt = await nested;
    expect(observer.envelopes.map(({ operationId }) => operationId)).toEqual([first.operationId, second.operationId]);
    const firstStatus = await bridge.getOperationStatus(first.operationId);
    expect(firstStatus).toMatchObject({ state: "committed" });
    expect(
      await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "First" } }] }, first)
    ).toEqual(firstStatus.state === "committed" ? firstStatus.receipt : undefined);
    expect(await bridge.getOperationStatus(second.operationId)).toEqual({ state: "committed", receipt: nestedReceipt });
    failing.unsubscribe();
    const next = await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "Next" } }] }, ctx());
    expect(observer.envelopes.map(({ seq }) => seq)).toEqual([
      before.page.asOfSeq + 1,
      nestedReceipt!.committedSeq,
      next.committedSeq,
    ]);
  });

  it("isolates failures on queued nested delivery from the outer caller and healthy observers", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const before = await bridge.snapshotTable(tableId, {});
    const first = ctx();
    const second = ctx();
    const observer = recordingObserver();
    let nested: ReturnType<typeof bridge.batchRows> | undefined;
    bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...recordingObserver(),
        event(envelope) {
          if (envelope.operationId === first.operationId) {
            nested = bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "Nested" } }] }, second);
          }
          if (envelope.operationId === second.operationId) throw new Error("Nested observer failed");
        },
      }
    );
    bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);

    const receipt = await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [nameColumnId]: "First" } }] },
      first
    );
    expect(nested).toBeDefined();
    const nestedReceipt = await nested;
    expect(observer.envelopes.map(({ seq, operationId }) => ({ seq, operationId }))).toEqual([
      { seq: receipt.committedSeq, operationId: first.operationId },
      { seq: nestedReceipt!.committedSeq, operationId: second.operationId },
    ]);
    expect(await bridge.getOperationStatus(second.operationId)).toEqual({ state: "committed", receipt: nestedReceipt });
  });

  it("recovers delivery after an observer throws while another bridge delivers independently", async () => {
    const bridge = createMemoryDatabaseBridge();
    const other = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seedTable(bridge);
    const otherTable = await seedTable(other);
    const before = await bridge.snapshotTable(tableId, {});
    const otherBefore = await other.snapshotTable(otherTable.tableId, {});
    const observer = recordingObserver();
    const otherObserver = recordingObserver();
    other.subscribeTable(otherTable.tableId, { afterSeq: otherBefore.page.asOfSeq }, otherObserver);
    let otherWrite: ReturnType<typeof other.batchRows> | undefined;
    const failure = new Error("Observer failed");
    const handle = bridge.subscribeTable(
      tableId,
      { afterSeq: before.page.asOfSeq },
      {
        ...observer,
        event() {
          otherWrite = other.batchRows(
            otherTable.tableId,
            {
              ops: [{ op: "create", row: { [otherTable.nameColumnId]: "Other" } }],
            },
            ctx()
          );
          throw failure;
        },
      }
    );
    await expect(
      bridge.batchRows(tableId, { ops: [{ op: "create", row: { [nameColumnId]: "Fail" } }] }, ctx())
    ).rejects.toMatchObject({ code: "unavailable", message: "The request failed." });
    await otherWrite;
    expect(otherObserver.envelopes).toHaveLength(1);
    handle.unsubscribe();
    bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq + 1 }, observer);
    const receipt = await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [nameColumnId]: "Next" } }] },
      ctx()
    );
    expect(observer.envelopes.map(({ seq }) => seq)).toEqual([receipt.committedSeq]);
  });
});
