import type { DatabaseBridge } from "docblocks-react-ui";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx, recordingObserver } from "./database-bridge-helpers";

const COMMITTED_AT = Date.parse("2030-01-01T00:00:00Z");
const RETENTION_SECONDS = 1;
const PAST_RETENTION = COMMITTED_AT + RETENTION_SECONDS * 1000 + 1;
const PROJECTION = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;

function replaySince(bridge: Pick<DatabaseBridge, "subscribeTable">, tableId: string, afterSeq: number) {
  const observer = recordingObserver();
  bridge.subscribeTable(tableId, { afterSeq }, observer).unsubscribe();
  expect(observer.resets).toEqual([]);
  return observer.envelopes;
}

afterEach(() => vi.useRealTimers());

describe("expired receipts on replay", () => {
  it.each([
    { scenario: "without a status lookup", expireThroughStatus: false },
    { scenario: "after status expiry even when the clock moves back", expireThroughStatus: true },
  ])("drops the delete preimage but keeps the transaction chain $scenario", async ({ expireThroughStatus }) => {
    vi.setSystemTime(COMMITTED_AT);
    const memory = createMemoryDatabaseBridge({ operationRetentionSeconds: RETENTION_SECONDS });
    const bridge = await withFormulaProjection(memory).openProjection!(PROJECTION);
    const { result: table } = await bridge.createTable({ name: "Notes" }, ctx());
    const { result: column } = await bridge.createColumn(
      table.id,
      { column: { name: "Label", type: "text", position: 0, nullable: true } },
      ctx()
    );
    const preimage = "Deleted row value";
    const inserted = await bridge.batchRows(
      table.id,
      { ops: [{ op: "create", row: { [column.id]: preimage } }] },
      ctx()
    );
    const row = inserted.result.rows[0]!;
    const afterSeq = inserted.committedSeq;
    const deleted = await bridge.batchRows(table.id, { ops: [{ op: "delete", rowId: row.id }] }, ctx());
    const original = replaySince(bridge, table.id, afterSeq);
    expect(original).toMatchObject([
      {
        kind: "commit",
        prevSeq: afterSeq,
        receipt: deleted,
        events: [{ type: "row.deleted", payload: { before: { cells: { [column.id]: preimage } } } }],
      },
    ]);

    vi.setSystemTime(PAST_RETENTION);
    if (expireThroughStatus) {
      await expect(bridge.getOperationStatus(deleted.operationId)).rejects.toMatchObject({ code: "operation_unknown" });
      vi.setSystemTime(COMMITTED_AT);
    }
    const renamed = await bridge.renameTable(table.id, { name: "Current notes" }, ctx());
    const next = replaySince(bridge, table.id, deleted.committedSeq);
    expect(next).toMatchObject([{ kind: "commit", prevSeq: deleted.committedSeq, receipt: renamed }]);

    const replay = replaySince(bridge, table.id, afterSeq);
    expect(replay).toEqual([{ ...original[0], kind: "invalidate", events: [], receipt: null }, ...next]);
    expect(JSON.stringify(replay)).not.toContain(preimage);

    const snapshot = memory.captureSnapshot();
    const stored = JSON.stringify(snapshot);
    expect(stored).not.toContain(preimage);
    expect(stored).not.toContain(deleted.txId);
    const restored = createMemoryDatabaseBridge({ snapshot });
    expect(await restored.snapshotTable(table.id, {})).toMatchObject({
      table: { name: "Current notes" },
      page: { rows: [] },
    });
    expect(replaySince(restored, table.id, 0)).toEqual([]);
  });

  it("drops an expired receipt from an existing invalidation without exposing private redo data", async () => {
    vi.setSystemTime(COMMITTED_AT);
    const memory = createMemoryDatabaseBridge({ operationRetentionSeconds: RETENTION_SECONDS });
    const bridge = await withFormulaProjection(memory).openProjection!(PROJECTION);
    const { result: table } = await bridge.createTable({ name: "Notes" }, ctx());
    const { formulas, history } = bridge.extensions!;
    const preimage = "Removed formula definition";
    const created = await formulas!.saveFormula(
      table.id,
      {
        name: preimage,
        expr: { kind: "literal", type: "text", value: "Computed" },
        expectedSchemaRevision: (await bridge.describeTable(table.id)).schemaRevision,
        registryVersion: "registry-1",
      },
      ctx()
    );
    const undo = await history!.getInverse(table.id, { operationId: created.operationId });
    const undone = await history!.reverse(table.id, { token: undo.token }, ctx());
    const redo = await history!.getInverse(table.id, { operationId: undone.operationId });
    const original = replaySince(bridge, table.id, created.committedSeq);
    expect(original).toMatchObject([{ kind: "invalidate", events: [], receipt: undone }]);

    vi.setSystemTime(PAST_RETENTION);
    const replay = replaySince(bridge, table.id, created.committedSeq);
    expect(replay).toEqual([{ ...original[0], receipt: null }]);
    const publicData = JSON.stringify({ replay, snapshot: memory.captureSnapshot() });
    expect(publicData).not.toContain(preimage);
    expect(publicData).not.toContain(undo.token);
    expect(publicData).not.toContain(redo.token);
  });
});
