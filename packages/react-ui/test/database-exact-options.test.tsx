// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { DatabaseBridge, DatabaseProjection, SubscriptionObserver } from "../src/database/bridge";
import { BridgeError, DBX_REVISION } from "../src/database/bridge";
import { useColumnForm } from "../src/database/grid/use-column-form";
import { refEntryKey, refEntryOf, useRefTables } from "../src/database/grid/use-ref-tables";
import { newMutationContext, useDatabaseTableSession } from "../src/database/use-database-table";
import { columnToGrid } from "../src/database/use-database-table/utils";
import { deferred, invalidateOf } from "./database-stream-recovery.helpers";

const EXACT = { revision: DBX_REVISION, scalarProfile: "exact-v1" } satisfies DatabaseProjection;

afterEach(cleanup);

async function enumForm(keepCatalogs = false) {
  const base = createMemoryDatabaseBridge();
  const { id: tableId } = (await base.createTable({ name: "Tasks" }, newMutationContext())).result;
  const { id: columnId } = (
    await base.createColumn(
      tableId,
      {
        column: { name: "Status", type: "text", nullable: true, position: 0, reference: { kind: "enum", many: false } },
        enumOptions: [{ name: "Todo" }],
      },
      newMutationContext()
    )
  ).result;
  const original = refEntryOf(columnToGrid((await base.describeTable(tableId)).columns[0]!))!;
  const protocol = { ...(await base.describeProtocol()), projection: EXACT };
  const observers = new Map<string, SubscriptionObserver>();
  const bridge = {
    ...base,
    describeProtocol: async () => protocol,
    subscribeTable: vi.fn<DatabaseBridge["subscribeTable"]>((id, _, observer) => {
      observers.set(id, observer);
      return { unsubscribe: () => undefined };
    }),
    snapshotTable: vi.fn(base.snapshotTable),
    batchRows: vi.fn(base.batchRows),
    updateColumn: vi.fn(base.updateColumn),
  };
  const ready = (id: string) => {
    act(() => observers.get(id)!.ready({ afterSeq: 0, headSeq: 0, protocol }));
  };
  const catalogs = [original, { ...original, tableId: "other" }];
  const { result, rerender } = renderHook(
    ({ withRefs }) => {
      const session = useDatabaseTableSession(bridge, tableId, undefined, undefined, EXACT);
      const { data } = session;
      const column = data.table?.columns.find((item) => item.id === columnId);
      const entry = column && refEntryOf(column);
      const watched = keepCatalogs ? catalogs : entry ? [entry] : [];
      const refs = useRefTables(session.bridge, withRefs ? watched : [], EXACT);
      const form = useColumnForm({
        bridge: session.bridge,
        tableId,
        data,
        refTableData: refs,
        readColumnOrder: () => undefined,
        onViewChange: () => undefined,
      });
      return { form, column, ref: entry && refs[refEntryKey(entry)] };
    },
    { initialProps: { withRefs: false } }
  );
  await waitFor(() => expect(observers.has(tableId)).toBe(true));
  ready(tableId);
  const open = () => act(() => result.current.form.openColumnFormEdit(result.current.column!));
  const refId = result.current.column!.refTableId!;
  const prepareRef = async () => {
    rerender({ withRefs: true });
    await waitFor(() => expect(observers.has(refId)).toBe(true));
  };
  const confirmRef = async () => {
    ready(refId);
    await waitFor(() => expect(Object.values(result.current.ref?.displays ?? {})).toEqual(["Todo"]));
  };
  const stageEdit = (keepOption = false) => {
    const options = keepOption ? (result.current.form.columnForm?.enumOptions ?? []) : [];
    act(() => {
      result.current.form.onColumnEnumOptionsChange([...options, { name: "Done", color: null }]);
      result.current.form.onColumnNameChange({ target: { value: "State" } } as React.ChangeEvent<HTMLInputElement>);
    });
  };
  return { bridge, result, rerender, open, observers, refId, tableId, prepareRef, confirmRef, stageEdit };
}

it("does not open or save the enum options form without a loaded reference", async () => {
  const { bridge, result, open, prepareRef, confirmRef, rerender, stageEdit } = await enumForm();
  open();
  expect(result.current.form.columnFormOpen).toBe(false);
  await prepareRef();
  open();
  expect(result.current.form.columnFormOpen).toBe(false);
  await confirmRef();
  open();
  expect(result.current.form.columnFormOpen).toBe(true);
  stageEdit();

  rerender({ withRefs: false });
  await act(async () => result.current.form.commitColumnForm());
  expect(bridge.batchRows).not.toHaveBeenCalled();
  expect(bridge.updateColumn).not.toHaveBeenCalled();
});

it("rejects form actions from the old render as soon as the reference disconnects", async () => {
  const { bridge, result, open, observers, refId, prepareRef, confirmRef, stageEdit } = await enumForm();
  await prepareRef();
  await confirmRef();
  const observer = observers.get(refId)!;
  const { form, column } = result.current;
  act(() => {
    observer.status("connecting");
    form.openColumnFormEdit(column!);
  });
  expect(result.current.form.columnFormOpen).toBe(false);

  await confirmRef();
  open();
  stageEdit();
  const { commitColumnForm } = result.current.form;
  const reads = bridge.snapshotTable.mock.calls.length;
  await act(async () => {
    observer.status("connecting");
    commitColumnForm();
  });
  expect(bridge.snapshotTable).toHaveBeenCalledTimes(reads);
  expect(bridge.batchRows).not.toHaveBeenCalled();
  expect(bridge.updateColumn).not.toHaveBeenCalled();
});

it.each(["connecting", "reset"] as const)("stops a pending enum save on reference %s", async (stop) => {
  const { bridge, result, open, observers, refId, prepareRef, confirmRef, stageEdit } = await enumForm();
  await prepareRef();
  await confirmRef();
  open();
  stageEdit();
  const delayed = deferred();
  const started = deferred();
  const snapshot = bridge.snapshotTable.getMockImplementation()!;
  bridge.snapshotTable.mockImplementationOnce(async (...args) => {
    started.release();
    await delayed.gate;
    return snapshot(...args);
  });
  act(() => result.current.form.commitColumnForm());
  await started.gate;
  const observer = observers.get(refId)!;
  act(() => {
    if (stop === "reset") observer.reset({ code: "replay_expired" });
    else observer.status(stop);
  });
  expect(result.current.ref?.loading).toBe(true);
  if (stop === "reset") {
    await waitFor(() => expect(observers.get(refId)).not.toBe(observer));
    await confirmRef();
  }
  await act(async () => delayed.release());
  expect(bridge.batchRows).not.toHaveBeenCalled();
  expect(bridge.updateColumn).not.toHaveBeenCalled();
  expect(result.current.form.columnFormOpen).toBe(true);

  if (stop === "connecting") {
    await act(async () => result.current.form.commitColumnForm());
    expect(bridge.batchRows).not.toHaveBeenCalled();
    expect(bridge.updateColumn).not.toHaveBeenCalled();
    await confirmRef();
  }
  await act(async () => result.current.form.commitColumnForm());
  expect(bridge.batchRows).toHaveBeenCalledTimes(1);
  expect(bridge.updateColumn).toHaveBeenCalledTimes(1);
  expect(result.current.form.columnFormOpen).toBe(false);
});

it.each(["disconnect", "unlink"])("cancels the enum rename retry after %s during the schema read", async (reason) => {
  const { bridge, result, open, observers, refId, prepareRef, confirmRef, stageEdit } = await enumForm();
  await prepareRef();
  await confirmRef();
  open();
  stageEdit();
  bridge.updateColumn.mockRejectedValueOnce(new BridgeError("conflict", "Conflict"));
  const describe = bridge.describeTable.bind(bridge);
  bridge.describeTable = async (id) => {
    const fresh = await describe(id);
    if (reason === "disconnect") observers.get(refId)!.status("connecting");
    else delete fresh.columns[0]!.reference;
    return fresh;
  };
  await act(async () => result.current.form.commitColumnForm());
  expect(bridge.updateColumn).toHaveBeenCalledTimes(1);
  expect(result.current.form.columnFormOpen).toBe(true);
});

it("binds the rename to the approved catalog even when both catalogs remain watched", async () => {
  const { bridge, result, open, observers, tableId, prepareRef, confirmRef, stageEdit } = await enumForm(true);
  await prepareRef();
  await confirmRef();
  open();
  stageEdit();
  const started = deferred();
  const delayed = deferred();
  const snapshot = bridge.snapshotTable.getMockImplementation()!;
  bridge.snapshotTable.mockImplementationOnce(async (...args) => {
    started.release();
    await delayed.gate;
    return snapshot(...args);
  });
  act(() => result.current.form.commitColumnForm());
  await started.gate;
  const next = await snapshot(tableId, {});
  next.columns[0]!.reference!.tableId = "other";
  bridge.snapshotTable.mockResolvedValueOnce(next);
  const last = next.page.asOfSeq;
  act(() => observers.get(tableId)!.event(invalidateOf(tableId, last + 1, last)));
  await waitFor(() => expect(result.current.column?.refTableId).toBe("other"));
  await act(async () => delayed.release());
  expect(bridge.updateColumn).not.toHaveBeenCalled();
});

it("keeps an issued option ID but sends no reorder or rename after a reference disconnect", async () => {
  const { bridge, result, open, observers, refId, prepareRef, confirmRef, stageEdit } = await enumForm();
  await prepareRef();
  await confirmRef();
  open();
  stageEdit(true);
  const delayed = deferred();
  const created = deferred();
  const batch = bridge.batchRows.getMockImplementation()!;
  bridge.batchRows.mockImplementationOnce(async (...args) => {
    const receipt = await batch(...args);
    created.release();
    await delayed.gate;
    return receipt;
  });
  act(() => result.current.form.commitColumnForm());
  await created.gate;
  act(() => observers.get(refId)!.status("closed"));
  await act(async () => delayed.release());
  expect(bridge.batchRows).toHaveBeenCalledTimes(1);
  expect(bridge.updateColumn).not.toHaveBeenCalled();
  expect(result.current.form.columnFormOpen).toBe(true);
  expect(result.current.form.columnForm?.enumOptions?.find((option) => option.name === "Done")?.rowId).toBeDefined();
});
