// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { newMutationContext } from "../src/database/use-database-table";
import { deferred } from "./database-stream-recovery.helpers";
import { cellOf, openHeaderMenu, stubPointerApi } from "./database-system-columns.helpers";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const GRANTS = { read: true, editData: true, saveCommonView: false, managePersonalViews: false };

beforeAll(() => {
  stubPointerApi();
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(cleanup);
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

async function setup() {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const tableId = (await bridge.createTable({ name: "Codes" }, newMutationContext())).result.id;
  const create = async (name: string, position: number) =>
    (
      await bridge.createColumn(
        tableId,
        { column: { name, type: "text", position, nullable: true } },
        newMutationContext()
      )
    ).result.id;
  const code = await create("Code", 0);
  const label = await create("Label", 1);
  await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [code]: "001", [label]: "A" } }] },
    newMutationContext()
  );
  const handle = await bridge.openProjection!(OFFER);
  return { bridge, handle, tableId, code, label };
}

const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-slot='docblocks/database-${name}']`)!;

async function openConversion(code: string) {
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("001"));
  await openHeaderMenu(code);
  expect(button("column-convert")).toBeTruthy();
  fireEvent.click(button("column-convert"));
  const option = await screen.findByRole<HTMLOptionElement>("option", { name: "Integer" });
  fireEvent.change(screen.getByRole("combobox", { name: "Target type" }), { target: { value: option.value } });
  fireEvent.click(screen.getByRole("button", { name: "Preview conversion" }));
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply conversion" }).disabled).toBe(false)
  );
}

it("gates conversion on an explicit edit grant and complete conversion extension", async () => {
  const { handle, tableId, code } = await setup();
  const mounted = render(<DatabaseTable bridge={handle} projection={OFFER} tableId={tableId} />);
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("001"));
  await openHeaderMenu(code);
  expect(button("column-convert")).toBeNull();
  mounted.unmount();
  const conversions = handle.extensions!.conversions!;
  const incompleteConversions = { ...conversions };
  Reflect.deleteProperty(incompleteConversions, "applyConversion");
  const incomplete = { ...handle, extensions: { ...handle.extensions, conversions: incompleteConversions } };
  render(<DatabaseTable bridge={incomplete} projection={OFFER} tableId={tableId} grants={GRANTS} />);
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("001"));
  await openHeaderMenu(code);
  expect(button("column-convert")).toBeNull();
});

it("recovers a lost conversion reply and reverses exact values and the local filter without losing sort", async () => {
  const { bridge, handle, tableId, code, label } = await setup();
  const conversions = handle.extensions!.conversions!;
  const apply = conversions.applyConversion.bind(conversions);
  const write = vi.spyOn(conversions, "applyConversion").mockImplementationOnce(async (...args) => {
    await apply(...args);
    throw new Error("Reply lost");
  });
  const history = handle.extensions!.history!;
  const inverse = vi.spyOn(history, "getInverse");
  const reverse = vi.spyOn(history, "reverse");
  const status = vi.spyOn(handle, "getOperationStatus");
  const snapshot = vi.spyOn(handle, "snapshotTable");
  const filter = { logic: "and" as const, conditions: [{ columnId: code, op: "is", value: "001" }] };
  const sort = [{ columnId: label, direction: "asc" as const }];
  const changed = vi.fn();
  render(
    <DatabaseTable
      bridge={handle}
      projection={OFFER}
      tableId={tableId}
      grants={GRANTS}
      view={{ filter, sort }}
      onViewChange={changed}
    />
  );
  await openConversion(code);
  expect(screen.getAllByText("001").length).toBeGreaterThan(1);
  expect(screen.getByText("1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Apply conversion" }));
  await waitFor(() => expect(button("undo")?.disabled).toBe(false));
  expect(write).toHaveBeenCalledOnce();
  const operationId = write.mock.calls[0]![3].operationId;
  expect(status).toHaveBeenCalledWith(operationId);
  expect(inverse).toHaveBeenCalledWith(tableId, { operationId });
  await waitFor(() => expect(changed).toHaveBeenCalledWith({ filter: { logic: "and", conditions: [] } }));
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("1"));
  expect((await bridge.snapshotTable(tableId, {})).page.rows[0]!.cells[code]).toBe("1");
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("redo")?.disabled).toBe(false));
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("001"));
  expect(changed).toHaveBeenLastCalledWith({ filter });
  expect((await bridge.snapshotTable(tableId, {})).page.rows[0]!.cells[code]).toBe("001");
  fireEvent.click(button("redo"));
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("1"));
  expect(changed).toHaveBeenLastCalledWith({ filter: { logic: "and", conditions: [] } });
  expect(reverse).toHaveBeenCalledTimes(2);
  expect(changed.mock.calls.every(([patch]) => !("sort" in patch))).toBe(true);
  expect(snapshot.mock.calls.at(-1)?.[1]).toEqual(
    expect.objectContaining({ sort: [{ fieldId: label, direction: "asc" }] })
  );
});

it("keeps status recovery in the active dialog after the new column arrives before the receipt", async () => {
  const { handle, tableId, code } = await setup();
  const conversions = handle.extensions!.conversions!;
  const apply = conversions.applyConversion.bind(conversions);
  const write = vi.spyOn(conversions, "applyConversion").mockImplementationOnce(async (...args) => {
    await apply(...args);
    throw new Error("lost");
  });
  vi.spyOn(handle, "getOperationStatus")
    .mockResolvedValueOnce({ state: "pending" })
    .mockResolvedValueOnce({ state: "pending" });
  render(<DatabaseTable bridge={handle} projection={OFFER} tableId={tableId} grants={GRANTS} />);
  await openConversion(code);
  fireEvent.click(screen.getByRole("button", { name: "Apply conversion" }));
  await waitFor(() => expect(button("conversion-status")).toBeTruthy());
  fireEvent.click(button("conversion-status"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(button("undo").disabled).toBe(false));
  expect(write).toHaveBeenCalledOnce();
});

it("discards an in-flight preview after edit permission is revoked", async () => {
  const { handle, tableId, code } = await setup();
  const conversions = handle.extensions!.conversions!;
  const preview = conversions.previewConversion.bind(conversions);
  const { gate, release } = deferred();
  const request = vi.spyOn(conversions, "previewConversion").mockImplementationOnce(async (...args) => {
    const result = await preview(...args);
    await gate;
    return result;
  });
  const write = vi.spyOn(conversions, "applyConversion");
  const table = (editData: boolean) => (
    <DatabaseTable bridge={handle} projection={OFFER} tableId={tableId} grants={{ ...GRANTS, editData }} />
  );
  const mounted = render(table(true));
  await waitFor(() => expect(cellOf(code)?.textContent).toBe("001"));
  await openHeaderMenu(code);
  fireEvent.click(button("column-convert"));
  const option = await screen.findByRole<HTMLOptionElement>("option", { name: "Integer" });
  fireEvent.change(screen.getByRole("combobox", { name: "Target type" }), { target: { value: option.value } });
  fireEvent.click(screen.getByRole("button", { name: "Preview conversion" }));
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  mounted.rerender(table(false));
  release();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  mounted.rerender(table(true));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(write).not.toHaveBeenCalled();
  expect(cellOf(code)?.textContent).toBe("001");
});
