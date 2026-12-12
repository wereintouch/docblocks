import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

const NOT_FOUND = { code: "not_found", message: "Operation not found." };

async function seedHistory(bridge = createMemoryDatabaseBridge()) {
  const { tableId, ageColumnId, nameColumnId } = await seedTable(bridge);
  const formulas = bridge.extensions!.formulas!;
  const save = async (fieldId: string, columnId?: string, mutation = ctx(), schemaRevision?: string) => {
    const expectedSchemaRevision = schemaRevision ?? (await bridge.describeTable(tableId)).schemaRevision;
    return formulas.saveFormula(
      tableId,
      {
        columnId,
        name: "Computed",
        expr: { kind: "field", columnId: fieldId },
        registryVersion: "registry-1",
        expectedSchemaRevision,
      },
      mutation
    );
  };
  const history = bridge.extensions!.history!;
  return {
    tableId,
    ageColumnId,
    nameColumnId,
    save,
    key: (operationId: string) => history.getInverse(tableId, { operationId }),
    reverse: (token: string, mutation = ctx()) => history.reverse(tableId, { token }, mutation),
  };
}

describe("private reversible bridge history", () => {
  it("recovers after a lost reply and keeps the key out of status, live receipts, replay, and snapshots", async () => {
    let dropReply = false;
    const bridge = createMemoryDatabaseBridge({
      onCommit: () => {
        if (dropReply) throw new Error("Reply lost");
      },
    });
    const { tableId, ageColumnId, save, key } = await seedHistory(bridge);
    const profile = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
    const projected = await withFormulaProjection(bridge).openProjection!(profile);
    const { page } = await projected.snapshotTable(tableId, {});
    const start = { afterSeq: page.asOfSeq };
    const protocols: unknown[] = [];
    const observers = [recordingObserver(), recordingObserver()];
    const handles = observers.map((observer) =>
      projected.subscribeTable(tableId, start, { ...observer, ready: ({ protocol }) => protocols.push(protocol) })
    );
    const protocol = await projected.describeProtocol();
    expect(protocol.capabilities).toContain("reversibleEditsV1");
    expect(protocols).toEqual([protocol, protocol]);

    const mutation = ctx();
    const { schemaRevision } = await bridge.describeTable(tableId);
    dropReply = true;
    await expect(save(ageColumnId, undefined, mutation, schemaRevision)).rejects.toThrow("Reply lost");
    dropReply = false;
    const status = await bridge.getOperationStatus(mutation.operationId);
    expect(status.state).toBe("committed");
    if (status.state !== "committed") throw new Error("Missing receipt.");
    const credential = await key(status.receipt.operationId);
    expect(await save(ageColumnId, undefined, mutation, schemaRevision)).toEqual(status.receipt);
    expect(await key(mutation.operationId)).toEqual(credential);
    expect(status.receipt.result).toEqual({ reversible: true });
    const replay = recordingObserver();
    projected.subscribeTable(tableId, start, replay).unsubscribe();
    const first = observers[0]!.envelopes[0]!;
    for (const observer of [...observers, replay]) expect(observer.envelopes).toEqual([first]);
    expect(first.receipt).toEqual(status.receipt);
    const snapshot = bridge.captureSnapshot();
    expect(JSON.stringify({ status, first, snapshot })).not.toContain(credential.token);
    handles.forEach((handle) => handle.unsubscribe());
  });

  it("makes unknown, wrong-table, and foreign-session credentials indistinguishable", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
    const receipt = await save(ageColumnId);
    const { token } = await key(receipt.operationId);
    const otherTable = (await bridge.createTable({ name: "Other" }, ctx())).result.id;
    const other = createMemoryDatabaseBridge({ snapshot: bridge.captureSnapshot() });
    const ownHistory = bridge.extensions!.history!;
    const otherHistory = other.extensions!.history!;
    const lookup = { operationId: receipt.operationId };
    await expect(key(crypto.randomUUID())).rejects.toMatchObject(NOT_FOUND);
    await expect(ownHistory.getInverse(otherTable, lookup)).rejects.toMatchObject(NOT_FOUND);
    await expect(otherHistory.getInverse(tableId, lookup)).rejects.toMatchObject(NOT_FOUND);
    await expect(ownHistory.reverse(otherTable, { token }, ctx())).rejects.toMatchObject(NOT_FOUND);
    await expect(otherHistory.reverse(tableId, { token }, ctx())).rejects.toMatchObject(NOT_FOUND);
    await expect(reverse("unknown-token")).rejects.toMatchObject(NOT_FOUND);
  });

  it("expires an owned key without changing the table or emitting an envelope", async () => {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    try {
      const bridge = createMemoryDatabaseBridge();
      const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
      const receipt = await save(ageColumnId);
      const { token, expiresAt } = await key(receipt.operationId);
      expect(expiresAt).toBe("2030-01-01T00:10:00.000Z");
      const before = await bridge.snapshotTable(tableId, {});
      const observer = recordingObserver();
      const handle = bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);
      vi.setSystemTime(new Date(expiresAt));
      const expired = { code: "conflict", details: { reason: "inverse_expired" } };
      await expect(reverse(token)).rejects.toMatchObject(expired);
      await expect(key(receipt.operationId)).rejects.toMatchObject(expired);
      expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
      expect(observer.envelopes).toEqual([]);
      handle.unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("undoes and redoes a formula creation with the same column ID and current rows", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
    const created = await save(ageColumnId);
    const [columnId] = Object.keys(created.revisions);
    expect(columnId).toBeDefined();
    const { token } = await key(created.operationId);
    const undone = await reverse(token);
    expect((await bridge.describeTable(tableId)).columns.map(({ id }) => id)).not.toContain(columnId);
    await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [ageColumnId]: "41" } }] }, ctx());
    const redo = await key(undone.operationId);
    expect(redo.token).not.toBe(token);
    await reverse(redo.token);
    const after = await bridge.snapshotTable(tableId, {});
    expect(after.columns.find(({ id }) => id === columnId)?.type).toBe("integer");
    expect(after.page.rows.some(({ cells }) => cells[columnId!] === "41")).toBe(true);
  });

  it("reverses a formula type change once, preserving unrelated schema and row edits", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, nameColumnId, save, key, reverse } = await seedHistory(bridge);
    const created = await save(ageColumnId);
    const columnId = Object.keys(created.revisions)[0]!;
    const replaced = await save(nameColumnId, columnId);
    const original = await bridge.snapshotTable(tableId, {});
    const row = original.page.rows[0]!;
    expect(row.cells[columnId]).toBe("Alice");
    await bridge.updateColumn(tableId, nameColumnId, { name: "Full name" }, ctx());
    await bridge.batchRows(
      tableId,
      {
        ops: [
          {
            op: "update",
            rowId: row.id,
            expectedRevision: row.revision,
            cells: { [ageColumnId]: "9007199254740993", [nameColumnId]: "Updated" },
          },
        ],
      },
      ctx()
    );
    const observer = recordingObserver();
    const current = await bridge.snapshotTable(tableId, {});
    const handle = bridge.subscribeTable(tableId, { afterSeq: current.page.asOfSeq }, observer);
    const { token } = await key(replaced.operationId);
    const mutation = ctx();
    const undo = await reverse(token, mutation);
    const after = await bridge.snapshotTable(tableId, {});
    expect(after.columns.find(({ id }) => id === columnId)?.type).toBe("integer");
    expect(after.columns.find(({ id }) => id === nameColumnId)?.name).toBe("Full name");
    expect(after.page.rows[0]?.cells).toMatchObject({ [columnId]: "9007199254740993", [nameColumnId]: "Updated" });
    const redoKey = await key(undo.operationId);
    const redo = await reverse(redoKey.token);
    expect(await key(redo.operationId)).not.toEqual(redoKey);
    expect(await reverse(token, mutation)).toEqual(undo);
    await expect(reverse(redoKey.token, mutation)).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(reverse(token)).rejects.toMatchObject(NOT_FOUND);
    expect(await bridge.getOperationStatus(undo.operationId)).toEqual({ state: "committed", receipt: undo });
    expect(observer.envelopes.map(({ receipt }) => receipt)).toEqual([undo, redo]);
    expect((await bridge.snapshotTable(tableId, {})).page.rows[0]?.cells[columnId]).toBe("Updated");
    handle.unsubscribe();
  });

  it("keeps an identical save and its reversal free of schema writes and events", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
    const created = await save(ageColumnId);
    const columnId = Object.keys(created.revisions)[0]!;
    const before = await bridge.snapshotTable(tableId, {});
    const observer = recordingObserver();
    const handle = bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);
    const unchanged = await save(ageColumnId, columnId);
    const undo = await reverse((await key(unchanged.operationId)).token);
    expect(await key(undo.operationId)).toHaveProperty("token");
    expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
    expect(observer.envelopes).toEqual([]);
    handle.unsubscribe();
  });

  it("rejects a stale affected-column revision without writes or delivery", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
    const created = await save(ageColumnId);
    const columnId = Object.keys(created.revisions)[0]!;
    await bridge.updateColumn(tableId, columnId, { name: "Edited" }, ctx());
    const before = await bridge.snapshotTable(tableId, {});
    const observer = recordingObserver();
    const handle = bridge.subscribeTable(tableId, { afterSeq: before.page.asOfSeq }, observer);
    await expect(reverse((await key(created.operationId)).token)).rejects.toMatchObject({ code: "conflict" });
    expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
    expect(observer.envelopes).toEqual([]);
    handle.unsubscribe();
  });

  it("protects active formula sources and rejects redo if its source was removed after undo", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, ageColumnId, save, key, reverse } = await seedHistory(bridge);
    const created = await save(ageColumnId);
    const before = await bridge.snapshotTable(tableId, {});
    await expect(bridge.deleteColumn(tableId, ageColumnId, ctx())).rejects.toMatchObject({ code: "conflict" });
    await expect(bridge.updateColumn(tableId, ageColumnId, { type: "text" }, ctx())).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await bridge.snapshotTable(tableId, {})).toEqual(before);
    const undo = await reverse((await key(created.operationId)).token);
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    const withoutSource = await bridge.snapshotTable(tableId, {});
    await expect(reverse((await key(undo.operationId)).token)).rejects.toMatchObject({ code: "conflict" });
    expect(await bridge.snapshotTable(tableId, {})).toEqual(withoutSource);
  });
});
