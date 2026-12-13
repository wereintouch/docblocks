import type { DatabaseBridge, SubscriptionObserver } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const HUGE = "9".repeat(1000);

async function setup() {
  const classic = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const exact = await classic.openProjection!(OFFER);
  const tableId = (await exact.createTable({ name: "Projection" }, ctx())).result.id;
  const amount = (
    await exact.createColumn(
      tableId,
      {
        column: { name: "Amount", type: "numeric", position: 0, nullable: true },
      },
      ctx()
    )
  ).result.id;
  const text = (
    await exact.createColumn(
      tableId,
      {
        column: { name: "Text", type: "text", position: 1, nullable: true },
      },
      ctx()
    )
  ).result.id;
  return { classic, exact, tableId, amount, text };
}

function watch(bridge: DatabaseBridge, tableId: string, afterSeq: number) {
  const observer: SubscriptionObserver = {
    ready: vi.fn(),
    event: vi.fn(),
    status: vi.fn(),
    error: vi.fn(),
    reset: vi.fn(),
  };
  const handle = bridge.subscribeTable(tableId, { afterSeq }, observer);
  return { observer, handle };
}

function expectClosed(w: ReturnType<typeof watch>) {
  expect.soft(w.observer.event).not.toHaveBeenCalled();
  expect.soft(w.observer.error).toHaveBeenCalledTimes(1);
  expect.soft(w.observer.error).toHaveBeenCalledWith(expect.objectContaining({ code: "protocol_mismatch" }));
  expect.soft(vi.mocked(w.observer.status).mock.calls.filter(([status]) => status === "closed")).toHaveLength(1);
}

describe("classic and exact database projections", () => {
  it("projects finite numeric cells in snapshots, receipts, status, live and replay without converting text", async () => {
    const { classic, exact, tableId, amount, text } = await setup();
    expect(classic).not.toBe(exact);
    expect((await classic.describeProtocol()).projection).toBeUndefined();
    expect((await exact.describeProtocol()).projection).toEqual(OFFER);
    const seq = (await exact.snapshotTable(tableId, {})).page.asOfSeq;
    const c = watch(classic, tableId, seq);
    const e = watch(exact, tableId, seq);
    expect(vi.mocked(e.observer.ready).mock.calls[0]?.[0].protocol.projection).toEqual(OFFER);
    expect(vi.mocked(c.observer.ready).mock.calls[0]?.[0].protocol.projection).toBeUndefined();
    const operation = ctx();
    const receipt = await exact.batchRows(
      tableId,
      {
        ops: [{ op: "create", row: { [amount]: "2.5", [text]: "001" }, beforeRowId: null }],
      },
      operation
    );
    const exactCells = { [amount]: "2.5", [text]: "001" };
    const classicCells = { [amount]: 2.5, [text]: "001" };
    expect(receipt.result.rows[0]?.cells).toEqual(exactCells);
    expect((await exact.snapshotTable(tableId, {})).page.rows[0]?.cells).toEqual(exactCells);
    expect.soft((await classic.snapshotTable(tableId, {})).page.rows[0]?.cells).toEqual(classicCells);
    expect(await exact.getOperationStatus(operation.operationId)).toMatchObject({
      state: "committed",
      receipt: { result: { rows: [{ cells: exactCells }] } },
    });
    expect
      .soft(await classic.getOperationStatus(operation.operationId))
      .toMatchObject({ state: "committed", receipt: { result: { rows: [{ cells: classicCells }] } } });
    const cr = watch(classic, tableId, seq);
    const er = watch(exact, tableId, seq);
    for (const w of [e, er]) {
      expect.soft(w.observer.event).toHaveBeenCalledTimes(1);
      expect.soft(vi.mocked(w.observer.event).mock.calls[0]?.[0]).toMatchObject({
        receipt: { result: { rows: [{ cells: exactCells }] } },
        events: [{ type: "row.created", payload: { row: { cells: exactCells } } }],
      });
    }
    for (const w of [c, cr]) {
      expect.soft(w.observer.event).toHaveBeenCalledTimes(1);
      expect.soft(vi.mocked(w.observer.event).mock.calls[0]?.[0]).toMatchObject({
        receipt: { result: { rows: [{ cells: classicCells }] } },
        events: [{ type: "row.created", payload: { row: { cells: classicCells } } }],
      });
    }
    for (const w of [c, e, cr, er]) w.handle.unsubscribe();
  });

  it("sorts classic numbers numerically and rejects stale exact writes after a classic move", async () => {
    const { classic, exact, tableId, amount } = await setup();
    const {
      result: { rows },
    } = await exact.batchRows(
      tableId,
      {
        ops: [
          { op: "create", row: { [amount]: "10" } },
          { op: "create", row: { [amount]: "2" } },
        ],
      },
      ctx()
    );
    const sort = [{ fieldId: amount, direction: "asc" as const }];
    const page = (await classic.snapshotTable(tableId, { sort })).page;
    expect.soft(page.rows.map((row) => row.cells[amount])).toEqual([2, 10]);
    const row = rows[1]!;
    await classic.batchRows(tableId, { ops: [{ op: "move", rowId: row.id, beforeRowId: rows[0]!.id }] }, ctx());
    await expect(
      exact.batchRows(
        tableId,
        { ops: [{ op: "update", rowId: row.id, cells: { [amount]: "4" }, expectedRevision: row.revision }] },
        ctx()
      )
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("rejects cursors from the other projection in both directions", async () => {
    const { classic, exact, tableId, amount } = await setup();
    await exact.batchRows(
      tableId,
      {
        ops: [
          { op: "create", row: { [amount]: "1" } },
          { op: "create", row: { [amount]: "2" } },
        ],
      },
      ctx()
    );
    const cp = (await classic.snapshotTable(tableId, { limit: 1 })).page;
    const ep = (await exact.snapshotTable(tableId, { limit: 1 })).page;
    expect(cp.nextCursor).toBeTruthy();
    expect(ep.nextCursor).toBeTruthy();
    await expect
      .soft(
        exact.queryNextPage(tableId, {
          cursor: cp.nextCursor!,
          asOfSeq: cp.asOfSeq,
          queryFingerprint: cp.queryFingerprint,
        })
      )
      .rejects.toMatchObject({ code: "cursor_expired" });
    await expect
      .soft(
        classic.queryNextPage(tableId, {
          cursor: ep.nextCursor!,
          asOfSeq: ep.asOfSeq,
          queryFingerprint: ep.queryFingerprint,
        })
      )
      .rejects.toMatchObject({ code: "cursor_expired" });
  });

  it("retains the original value type in historical receipts and replay after conversion", async () => {
    const { classic, exact, tableId, amount } = await setup();
    const seq = (await exact.snapshotTable(tableId, {})).page.asOfSeq;
    const operation = ctx();
    const receipt = await exact.batchRows(tableId, { ops: [{ op: "create", row: { [amount]: "2.5" } }] }, operation);
    const conversions = exact.extensions!.conversions!;
    const preview = await conversions.previewConversion(tableId, amount, { target: { type: "text" } });
    await conversions.applyConversion(tableId, amount, { previewId: preview.previewId }, ctx());
    const exactReplay = watch(exact, tableId, seq);
    const classicReplay = watch(classic, tableId, seq);
    expect(await exact.getOperationStatus(operation.operationId)).toMatchObject({ state: "committed", receipt });
    expect
      .soft(await classic.getOperationStatus(operation.operationId))
      .toMatchObject({ state: "committed", receipt: { result: { rows: [{ cells: { [amount]: 2.5 } }] } } });
    expect(vi.mocked(exactReplay.observer.event).mock.calls[0]?.[0]).toMatchObject({
      receipt,
      events: [{ type: "row.created", payload: { row: { cells: { [amount]: "2.5" } } } }],
    });
    expect.soft(vi.mocked(classicReplay.observer.event).mock.calls[0]?.[0]).toMatchObject({
      receipt: { result: { rows: [{ cells: { [amount]: 2.5 } }] } },
      events: [{ type: "row.created", payload: { row: { cells: { [amount]: 2.5 } } } }],
    });
    exactReplay.handle.unsubscribe();
    classicReplay.handle.unsubscribe();
  });

  it.each(["numeric", "formula"] as const)(
    "closes classic live and replay before incompatible %s payloads",
    async (kind) => {
      const { classic, exact, tableId, amount } = await setup();
      const first = await exact.batchRows(tableId, { ops: [{ op: "create", row: { [amount]: "2" } }] }, ctx());
      const seq = (await exact.snapshotTable(tableId, {})).page.asOfSeq;
      const live = watch(classic, tableId, seq);
      const exactLive = watch(exact, tableId, seq);
      expect(live.observer.ready).toHaveBeenCalledTimes(1);
      expect(exactLive.observer.ready).toHaveBeenCalledTimes(1);
      const operation = ctx();
      if (kind === "numeric") {
        const receipt = await exact.batchRows(tableId, { ops: [{ op: "create", row: { [amount]: HUGE } }] }, operation);
        expect(receipt.result.rows[0]?.cells[amount]).toBe(HUGE);
      } else {
        const schema = await exact.describeTable(tableId);
        await exact.extensions!.formulas!.saveFormula(
          tableId,
          {
            name: "Computed",
            expr: { kind: "field", columnId: amount },
            registryVersion: "registry-1",
            expectedSchemaRevision: schema.schemaRevision,
          },
          operation
        );
      }
      const replay = watch(classic, tableId, seq);
      const exactReplay = watch(exact, tableId, seq);
      expectClosed(live);
      expectClosed(replay);
      expect.soft(exactLive.observer.event).toHaveBeenCalledTimes(1);
      expect.soft(exactReplay.observer.event).toHaveBeenCalledTimes(1);
      expect.soft(exactLive.observer.error).not.toHaveBeenCalled();
      expect.soft(exactReplay.observer.error).not.toHaveBeenCalled();
      await expect.soft(classic.snapshotTable(tableId, {})).rejects.toMatchObject({ code: "protocol_mismatch" });
      await expect
        .soft(classic.getOperationStatus(operation.operationId))
        .rejects.toMatchObject({ code: "protocol_mismatch" });
      expect((await exact.getOperationStatus(operation.operationId)).state).toBe("committed");
      const snapshot = await exact.snapshotTable(tableId, {});
      let fresh: ReturnType<typeof watch> | undefined;
      if (kind === "numeric") {
        expect(snapshot.page.rows.some((row) => row.cells[amount] === HUGE)).toBe(true);
        for (const w of [exactLive, exactReplay]) {
          expect(vi.mocked(w.observer.event).mock.calls[0]?.[0]).toMatchObject({
            events: [{ type: "row.created", payload: { row: { cells: { [amount]: HUGE } } } }],
            receipt: { result: { rows: [{ cells: { [amount]: HUGE } }] } },
          });
        }
      } else {
        await expect.soft(classic.describeTable(tableId)).rejects.toMatchObject({ code: "protocol_mismatch" });
        fresh = watch(classic, tableId, snapshot.page.asOfSeq);
        expect.soft(fresh.observer.ready).not.toHaveBeenCalled();
        expectClosed(fresh);
        const computed = snapshot.columns.find((column) => column.name === "Computed")!;
        expect(snapshot.page.rows[0]?.cells[computed.id]).toBe("2");
        await expect(
          classic.batchRows(
            tableId,
            {
              ops: [
                {
                  op: "update",
                  rowId: first.result.rows[0]!.id,
                  expectedRevision: first.result.rows[0]!.revision,
                  cells: { [computed.id]: 999 },
                },
              ],
            },
            ctx()
          )
        ).rejects.toMatchObject({ code: "validation", details: { reason: "computed_column_read_only" } });
        expect((await exact.snapshotTable(tableId, {})).page.asOfSeq).toBe(snapshot.page.asOfSeq);
      }
      const closed = fresh ? [live, replay, fresh] : [live, replay];
      const calls = closed.map(({ observer }) =>
        Object.values(observer).map((callback) => vi.mocked(callback).mock.calls.length)
      );
      await exact.batchRows(tableId, { ops: [{ op: "create", row: { [amount]: "3" } }] }, ctx());
      closed.forEach(({ observer }, index) => {
        expect
          .soft(Object.values(observer).map((callback) => vi.mocked(callback).mock.calls.length))
          .toEqual(calls[index]);
      });
      for (const w of [...closed, exactLive, exactReplay]) w.handle.unsubscribe();
    }
  );
});
