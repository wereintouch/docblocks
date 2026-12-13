// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import type { DatabaseBlock } from "docblocks-core";

import { BridgeError } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import type { DatabaseTableProps } from "../src/database/standalone/DatabaseTable";
import { ctx, deferred, seed } from "./database-stream-recovery.helpers";
import { renderGrid, stubPointerApi } from "./database-system-columns.helpers";

const EDIT_GRANTS = { read: true, editData: true, saveCommonView: false, managePersonalViews: false };

beforeAll(stubPointerApi);
afterEach(cleanup);

function renderTable(props: DatabaseTableProps) {
  render(<DatabaseTable {...props} grants={EDIT_GRANTS} />);
}

function slot(name: string) {
  return document.querySelector<HTMLElement>(`[data-slot='docblocks/database-formula${name ? `-${name}` : ""}']`);
}

async function openEditor() {
  await waitFor(() => expect(slot("")).not.toBeNull());
  fireEvent.click(slot("")!);
  await waitFor(() => expect(slot("expression")).not.toBeNull());
}

function saveButton() {
  return Array.from(slot("editor")!.querySelectorAll("button")).find((button) =>
    /Save|Сохранить/.test(button.textContent)
  )!;
}

function edit(text: string) {
  fireEvent.change(slot("expression")!, { target: { value: text } });
}

async function setup() {
  const wrapper = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId, nameColumnId } = await seed(wrapper);
  const handle = await wrapper.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
  const bridge = { ...wrapper, openProjection: async () => handle };
  const formulas = handle.extensions!.formulas!;
  const { schemaRevision } = await handle.describeTable(tableId);
  const expr = { kind: "literal", type: "integer", value: "2" } as const;
  await formulas.saveFormula(
    tableId,
    { name: "Total", expr, registryVersion: "registry-1", expectedSchemaRevision: schemaRevision },
    ctx()
  );
  const schema = await handle.describeTable(tableId);
  const columnId = schema.columns.find((column) => column.name === "Total")!.id;
  const commit = formulas.saveFormula.bind(formulas);
  const save = vi.spyOn(formulas, "saveFormula");
  const preview = vi.spyOn(formulas, "previewFormula");
  return { bridge, handle, tableId, nameColumnId, columnId, formulas, commit, save, preview, schema, expr };
}

it("reopens a typed formula and saves it without changing its name, AST or schema revision", async () => {
  const { bridge, handle, tableId, columnId, preview, save, schema, expr } = await setup();
  renderTable({ bridge, tableId });
  await openEditor();
  expect((slot("expression") as HTMLTextAreaElement).value).toBe("2");
  await waitFor(() => expect(slot("preview")?.textContent).toContain("integer"));
  expect(preview).toHaveBeenCalledWith(tableId, { columnId, expr, registryVersion: "registry-1" });
  fireEvent.click(saveButton());
  await waitFor(() => expect(slot("editor")).toBeNull());
  expect(save).toHaveBeenCalledWith(
    tableId,
    { columnId, name: "Total", expr, registryVersion: "registry-1", expectedSchemaRevision: schema.schemaRevision },
    expect.anything()
  );
  expect(await handle.describeTable(tableId)).toEqual(schema);
});

it("requires the current preview, ignores superseded failures and blocks a rejected draft", async () => {
  const { bridge, tableId, preview, save } = await setup();
  const { gate, release } = deferred();
  preview.mockImplementationOnce(async () => {
    await gate;
    throw new Error("old preview");
  });
  renderTable({ bridge, tableId });
  await openEditor();
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
  expect(saveButton().disabled).toBe(true);
  edit("true");
  await waitFor(() => expect(slot("preview")?.textContent).toContain("boolean"));
  await act(async () => {
    release();
    await gate;
  });
  expect(slot("preview")?.textContent).toContain("boolean");
  expect(saveButton().disabled).toBe(false);
  preview.mockRejectedValueOnce(new Error("Preview unavailable"));
  edit("false");
  expect(saveButton().disabled).toBe(true);
  await waitFor(() => expect(slot("editor")?.textContent).toContain("The request failed."));
  expect(slot("editor")?.textContent).not.toContain("Preview unavailable");
  expect(saveButton().disabled).toBe(true);
  expect(save).not.toHaveBeenCalled();
});

it("uses only advertised functions and refuses to reinterpret a stored formula under another registry", async () => {
  const { bridge, tableId, formulas, preview } = await setup();
  const registry = await formulas.getFormulaRegistry();
  vi.spyOn(formulas, "getFormulaRegistry").mockResolvedValue({ ...registry, version: "other", functions: [] });
  renderTable({ bridge, tableId });
  await openEditor();
  await waitFor(() => expect(slot("editor")?.textContent).toMatch(/Unsupported registry|Неподдерживаемая версия/));
  expect(saveButton().disabled).toBe(true);
  fireEvent.change(slot("target")!, { target: { value: (slot("target") as HTMLSelectElement).options[0]!.value } });
  edit("add(1, 2)");
  expect(slot("parse-error")).not.toBeNull();
  expect(slot("functions")?.textContent).not.toContain("add(");
  expect(preview).not.toHaveBeenCalled();
});

it("ignores a late result for another target even when both expressions are identical", async () => {
  const { bridge, handle, tableId, preview, save } = await setup();
  const { gate, release } = deferred();
  preview.mockImplementationOnce(async () => {
    await gate;
    return { resultType: "boolean", samples: [], diagnostics: [] };
  });
  renderTable({ bridge, tableId });
  await openEditor();
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
  fireEvent.change(slot("target")!, { target: { value: "" } });
  edit("2");
  fireEvent.change(slot("name")!, { target: { value: "Second" } });
  await waitFor(() => expect(slot("preview")?.textContent).toContain("integer"));
  await act(async () => {
    release();
    await gate;
  });
  expect(slot("preview")?.textContent).toContain("integer");
  fireEvent.click(saveButton());
  await waitFor(() => expect(slot("editor")).toBeNull());
  expect(save.mock.calls[0]?.[1]).not.toHaveProperty("columnId");
  expect((await handle.describeTable(tableId)).columns.map(({ name }) => name)).toEqual(["Name", "Total", "Second"]);
});

it("removes obsolete nested conditions but preserves a concurrent edit to another column", async () => {
  const { bridge, tableId, nameColumnId, columnId, commit, save } = await setup();
  const { gate, release } = deferred();
  save.mockImplementationOnce(async (...args) => {
    await gate;
    return commit(...args);
  });
  const { doc, blockId } = renderGrid(bridge, tableId, { grants: EDIT_GRANTS });
  const groups = [{ logic: "or" as const, conditions: [{ columnId, op: ">=", value: "2" }] }];
  const filter = { logic: "and" as const, conditions: [], groups };
  const sort = [{ columnId, direction: "asc" as const }];
  await act(async () => doc.updateBlock(blockId, { filter, sort }));
  await openEditor();
  edit("true");
  await waitFor(() => expect(slot("type-warning")).not.toBeNull());
  fireEvent.click(saveButton());
  expect(save).toHaveBeenCalledTimes(1);
  const conditions = [{ columnId: nameColumnId, op: "is", value: "Alice" }];
  const updatedGroup = { logic: "or" as const, conditions: [{ columnId, op: ">=", value: "1" }] };
  await act(async () => {
    doc.updateBlock(blockId, { filter: { ...filter, conditions, groups: [...groups, updatedGroup] } });
    doc.setTitle("Edited");
  });
  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() => expect(slot("editor")).toBeNull());
  const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
  expect(attrs.filter).toEqual({ logic: "and", conditions });
  expect(attrs.sort).toEqual(sort);
  await act(async () => doc.undo());
  expect(doc.meta.title).not.toBe("Edited");
  expect((doc.getBlock(blockId) as DatabaseBlock).attrs.filter).toEqual(attrs.filter);
});

it.each(["new", "re-added", "duplicate"])(
  "keeps a %s condition after the schema event precedes the receipt",
  async (kind) => {
    const { bridge, tableId, nameColumnId, columnId, commit, save } = await setup();
    const { gate, release } = deferred();
    save.mockImplementationOnce(async (...args) => {
      const result = await commit(...args);
      await gate;
      return result;
    });
    const { doc, blockId } = renderGrid(bridge, tableId, { grants: EDIT_GRANTS });
    // This operator remains queryable on both types, so the new schema can arrive before the receipt.
    const predicate = { columnId, op: "formula_error" };
    const other = { columnId: nameColumnId, op: "is", value: "Alice" };
    const groups = kind === "duplicate" ? [{ logic: "or" as const, conditions: [predicate, other] }] : undefined;
    const filter = { logic: "and" as const, conditions: [predicate], ...(groups ? { groups } : {}) };
    await act(async () => doc.updateBlock(blockId, { filter }));
    await openEditor();
    edit("true");
    await waitFor(() => expect(slot("type-warning")).not.toBeNull());
    fireEvent.click(saveButton());
    const readFilter = () => (doc.getBlock(blockId) as DatabaseBlock).attrs.filter;
    await waitFor(() => expect(slot("editor")?.textContent).toMatch(/schema changed|Схема таблицы изменилась/));
    await act(async () => doc.updateBlock(blockId, { filter: { ...filter, conditions: [] } }));
    const updated = kind === "new" ? { ...filter, conditions: [{ columnId, op: "is", value: true }] } : filter;
    await act(async () => doc.updateBlock(blockId, { filter: updated }));
    await act(async () => {
      release();
      await gate;
    });
    await waitFor(() => expect(slot("editor")).toBeNull());
    const expected = groups ? { ...updated, groups: [{ logic: "or", conditions: [other] }] } : updated;
    expect(readFilter()).toEqual(expected);
  }
);

it("drops a receipt that arrives in the same turn as a fatal stream error", async () => {
  const { bridge, handle, tableId, columnId, commit, save } = await setup();
  const subscribe = vi.spyOn(handle, "subscribeTable");
  const changed = vi.fn();
  const filter = { logic: "and" as const, conditions: [{ columnId, op: "formula_error" }] };
  save.mockImplementationOnce(async (...args) => {
    const receipt = await commit(...args);
    subscribe.mock.calls.at(-1)![2].error(new BridgeError("forbidden", "Access revoked"));
    return receipt;
  });
  renderTable({ bridge, tableId, view: { filter }, onViewChange: changed });
  await openEditor();
  edit("true");
  await waitFor(() => expect(slot("type-warning")).not.toBeNull());
  await act(async () => {
    fireEvent.click(saveButton());
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(slot("editor")).toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it("does not write another view's filters when a peer changes the schema", async () => {
  const { bridge, tableId, columnId, commit, schema } = await setup();
  const { doc, blockId } = renderGrid(bridge, tableId, { grants: EDIT_GRANTS });
  const filter = { logic: "and" as const, conditions: [{ columnId, op: "formula_error" }] };
  await act(async () => doc.updateBlock(blockId, { filter }));
  await openEditor();
  await act(async () => {
    await commit(
      tableId,
      {
        columnId,
        name: "Total",
        expr: { kind: "literal", type: "boolean", value: true },
        registryVersion: "registry-1",
        expectedSchemaRevision: schema.schemaRevision,
      },
      ctx()
    );
  });
  await waitFor(() => expect(slot("editor")?.textContent).toMatch(/schema changed|Схема таблицы изменилась/));
  expect((doc.getBlock(blockId) as DatabaseBlock).attrs.filter).toEqual(filter);
});

it("does not remove nested conditions or retry automatically after a save conflict", async () => {
  const { bridge, tableId, nameColumnId, columnId, save } = await setup();
  const changed = vi.fn();
  const filter = {
    logic: "and" as const,
    conditions: [{ columnId: nameColumnId, op: "is", value: "Alice" }],
    groups: [{ logic: "or" as const, conditions: [{ columnId, op: "is", value: "2" }] }],
  };
  save.mockRejectedValueOnce(new BridgeError("conflict", "Changed on server"));
  renderTable({ bridge, tableId, view: { filter }, onViewChange: changed });
  await openEditor();
  edit("true");
  await waitFor(() => expect(slot("type-warning")).not.toBeNull());
  fireEvent.click(saveButton());
  await waitFor(() => expect(slot("error")?.textContent).toBe("Changed on server"));
  expect(save).toHaveBeenCalledTimes(1);
  expect(changed).not.toHaveBeenCalled();
});

it("keeps an edited draft pinned to its schema even when the bridge delivers a new revision", async () => {
  const { bridge, handle, tableId, nameColumnId, save } = await setup();
  renderTable({ bridge, tableId });
  await openEditor();
  edit("3");
  await waitFor(() => expect(slot("preview")?.textContent).toContain("integer"));
  await act(async () => {
    await handle.updateColumn(tableId, nameColumnId, { name: "Label" }, ctx());
  });
  await waitFor(() => expect(saveButton().disabled).toBe(true));
  expect((slot("expression") as HTMLTextAreaElement).value).toBe("3");
  fireEvent.click(saveButton());
  expect(save).not.toHaveBeenCalled();
});
