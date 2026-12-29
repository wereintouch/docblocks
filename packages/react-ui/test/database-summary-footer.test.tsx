// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { BridgeError, type DatabaseBridge, DatabaseTable, newMutationContext as ctx } from "../src";
import { deferred, seed as seedPeople } from "./database-stream-recovery.helpers";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

async function seed(legacy = false) {
  const base = createMemoryDatabaseBridge();
  const descriptor = await base.describeProtocol();
  const bridge: DatabaseBridge = {
    ...base,
    openProjection: undefined,
    describeProtocol: async () => ({
      ...descriptor,
      capabilities: descriptor.capabilities.filter((key) => !legacy || key !== "columnSummariesV1"),
    }),
    snapshotTable: (id, query) => {
      if (legacy && query.summaries) throw new Error("Unnegotiated summaries");
      return base.snapshotTable(id, { ...query, limit: 1 });
    },
  };
  const tableId = (await bridge.createTable({ name: "Sales" }, ctx())).result.id;
  const column = { name: "Price", type: "integer", position: 0, nullable: true };
  const columnId = (await bridge.createColumn(tableId, { column }, ctx())).result.id;
  const { result } = await bridge.batchRows(
    tableId,
    { ops: [1, 3, 5].map((n) => ({ op: "create", row: { [columnId]: n } })) },
    ctx()
  );
  return { bridge, tableId, columnId, last: result.rows[2]!.id };
}

it.each([false, true])("keeps filtered totals current after an off-page edit (legacy: %s)", async (legacy) => {
  const { bridge, tableId, columnId, last } = await seed(legacy);
  const changed = vi.fn();
  render(
    <DatabaseTable
      bridge={bridge}
      tableId={tableId}
      readOnly
      onViewChange={changed}
      view={{
        filter: { logic: "and", conditions: [{ columnId, op: ">", value: 1 }] },
        summaries: [{ columnId, op: "sum" }],
      }}
    />
  );
  await screen.findByText("Sum: 8");
  expect(screen.queryByRole("button", { name: /Summary/ })).toBeNull();
  await act(async () => {
    await bridge.batchRows(tableId, { ops: [{ op: "update", rowId: last, cells: { [columnId]: 7 } }] }, ctx());
  });
  await screen.findByText("Sum: 10");
  expect(changed).not.toHaveBeenCalled();
});

it("preserves every digit of a classic safe integer", async () => {
  const { bridge, tableId, columnId, last } = await seed();
  await bridge.batchRows(
    tableId,
    { ops: [{ op: "update", rowId: last, cells: { [columnId]: Number.MAX_SAFE_INTEGER } }] },
    ctx()
  );
  render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ summaries: [{ columnId, op: "max" }] }} />);
  await screen.findByText("Maximum: 9,007,199,254,740,991");
});

it.each([false, true])("invalidates totals on refresh and ignores superseded replies (legacy: %s)", async (legacy) => {
  const { bridge, tableId, columnId, last } = await seed(legacy);
  const update = (value: number) =>
    act(async () => {
      await bridge.batchRows(tableId, { ops: [{ op: "update", rowId: last, cells: { [columnId]: value } }] }, ctx());
    });
  const read = bridge.snapshotTable;
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ summaries: [{ columnId, op: "sum" }] }} />);
  await screen.findByText("Sum: 9");
  const delayed = deferred();
  snapshot.mockImplementationOnce(async (id, query) => {
    const result = await read(id, query);
    await delayed.gate;
    return result;
  });
  await update(6);
  expect(screen.queryByText("Sum: 9")).toBeNull();
  await update(7);
  await screen.findByText("Sum: 11");
  await act(async () => delayed.release());
  expect(screen.getByText("Sum: 11")).toBeTruthy();
  snapshot.mockRejectedValueOnce(new BridgeError("unavailable", "Refresh failed"));
  await update(8);
  await screen.findByText("Summary unavailable");
  expect(screen.queryByText("Sum: 11")).toBeNull();
  await update(9);
  await screen.findByText("Sum: 13");
});

it("shows the last named view's summary without exposing edits when locked", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seedPeople(bridge);
  const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const exact = await bridge.openProjection!(projection);
  const views = exact.extensions!.views!;
  const { common } = await views.listViews(tableId);
  const mine = await views.createView(
    tableId,
    { name: "Totals", config: { ...common.config, grid: { summaries: [{ columnId: nameColumnId, op: "unique" }] } } },
    ctx()
  );
  await views.setLastView(tableId, mine.id, ctx());
  const save = vi.spyOn(views, "saveView");
  const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };
  render(<DatabaseTable bridge={exact} projection={projection} tableId={tableId} grants={grants} readOnly />);
  fireEvent.click(await screen.findByText("Count unique: 2"));
  expect(screen.queryByRole("button", { name: /Summary/ })).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("selects and removes a column summary without changing the table", async () => {
  const { bridge, tableId, columnId } = await seed();
  const changed = vi.fn();
  render(<DatabaseTable bridge={bridge} tableId={tableId} onViewChange={changed} />);
  const open = async () => {
    const trigger = await screen.findByRole("button", { name: /Summary for Price/ });
    fireEvent.keyDown(trigger, { key: "Enter" });
  };
  await open();
  expect(screen.queryByText("Earliest date")).toBeNull();
  fireEvent.click(await screen.findByText("Median"));
  await screen.findByText("Median: 3");
  expect(changed).toHaveBeenCalledWith({ summaries: [{ columnId, op: "median" }] });
  await open();
  fireEvent.click(await screen.findByText("No summary"));
  await waitFor(() => expect(changed).toHaveBeenLastCalledWith({ summaries: [] }));
  expect(screen.queryByText("Median: 3")).toBeNull();
});
