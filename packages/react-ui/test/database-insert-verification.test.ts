import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { describe, expect, it } from "vitest";

import type { DatabaseBridge, MutationContext, TableEvent, TableSnapshot } from "../src/database/bridge";
import { createInsertTracker } from "../src/database/use-database-table/insert-tracker";
import type { RowOpsContext } from "../src/database/use-database-table/models";
import { createRowWriteOps } from "../src/database/use-database-table/row-write-ops";

const context = (): MutationContext => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });

function invalidate(tableId: string, seq: number): TableEvent {
  return {
    kind: "invalidate",
    tableId,
    seq,
    prevSeq: seq - 1,
    txId: "delete",
    originSessionId: null,
    operationId: null,
    receipt: null,
    events: [],
  };
}

describe("pending insert verification", () => {
  it.each(["receipt", "refresh"])("does not publish a stale positive %s scan after invalidation", async (stage) => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = (await bridge.createTable({ name: "Rows" }, context())).result.id;
    const inserts = createInsertTracker();
    let releaseScan = () => {};
    let scanned = () => {};
    const scanGate = new Promise<void>((resolve) => {
      releaseScan = resolve;
    });
    const read = new Promise<void>((resolve) => {
      scanned = resolve;
    });
    let rowId = "";
    let receiptSeq = 0;
    let scannedSnapshot: TableSnapshot | undefined;
    const wrapped: DatabaseBridge = {
      ...bridge,
      batchRows: async (id, input, mutation) => {
        const receipt = await bridge.batchRows(id, input, mutation);
        rowId = receipt.result.rows[0]?.id ?? rowId;
        receiptSeq = receipt.committedSeq;
        if (stage === "receipt") pageRef.current.asOfSeq = receiptSeq + 1;
        return receipt;
      },
      snapshotTable: async (id, query) => {
        const snapshot = await bridge.snapshotTable(id, query);
        scannedSnapshot = snapshot;
        scanned();
        await scanGate;
        return { ...snapshot, page: { ...snapshot.page, asOfSeq: pageRef.current.asOfSeq } };
      },
    };
    let refreshCallback: ((snapshot: TableSnapshot) => void) | undefined;
    let pending: unknown = null;
    let undoCount = 0;
    const pageRef = { current: { asOfSeq: stage === "receipt" ? 2 : 0, fingerprint: "" } };
    const ctx: RowOpsContext = {
      bridge: wrapped,
      writes: wrapped,
      tableId,
      inserts,
      pageRef,
      rowsRef: { current: [] },
      pendingRowRef: { current: null },
      revisionsRef: { current: new Map() },
      capabilitiesRef: { current: [] },
      setRows: () => {},
      setPendingRow: (value) => {
        pending = value;
      },
      pushUndo: () => {
        undoCount++;
      },
      refresh: (callback) => {
        refreshCallback = callback;
      },
      noteError: () => {},
      casOf: () => ({}),
      captureTail: () => () => true,
    };
    const insertion = createRowWriteOps(ctx).insertRow();
    if (stage === "refresh") {
      await insertion;
      const snapshot = await bridge.snapshotTable(tableId, {});
      pageRef.current.asOfSeq = snapshot.page.asOfSeq + 1;
      refreshCallback?.({ ...snapshot, page: { ...snapshot.page, asOfSeq: pageRef.current.asOfSeq, rows: [] } });
    }
    await read;
    const deleted = await bridge.batchRows(tableId, { ops: [{ op: "delete", rowId }] }, context());
    inserts.observe(invalidate(tableId, Math.max(deleted.committedSeq, pageRef.current.asOfSeq + 1)), () => {});
    releaseScan();
    await insertion;
    if (stage === "receipt" && scannedSnapshot) {
      refreshCallback?.({
        ...scannedSnapshot,
        page: { ...scannedSnapshot.page, asOfSeq: pageRef.current.asOfSeq, rows: [] },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(receiptSeq).toBeGreaterThan(0);
    expect(undoCount).toBe(1);
    expect(pending).toBeNull();
  });
});
