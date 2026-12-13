// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { useState } from "react";

import { FormulaEditor } from "../src/database/grid/FormulaEditor";
import { FormulaSuggestions } from "../src/database/grid/FormulaSuggestions";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { openFormulaEditor } from "./database-formula-menu.helpers";
import { ctx, seed } from "./database-stream-recovery.helpers";
import { stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

it("suggests a field at the caret and inserts its valid reference", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  render(
    <DatabaseTable
      bridge={bridge}
      tableId={tableId}
      grants={{ read: true, editData: true, saveCommonView: false, managePersonalViews: false }}
    />
  );
  await openFormulaEditor();
  const input = await waitFor(() => {
    const element = document.querySelector<HTMLTextAreaElement>('[data-slot="docblocks/database-formula-expression"]');
    expect(element).not.toBeNull();
    return element!;
  });
  await waitFor(() =>
    expect(document.querySelector('[data-slot="docblocks/database-formula-functions"]')).not.toBeNull()
  );
  fireEvent.change(input, { target: { value: "Na", selectionStart: 2, selectionEnd: 2 } });
  const option = await waitFor(() => {
    const element = document.querySelector<HTMLElement>('[role="option"]');
    expect(element?.textContent).toContain("Name");
    return element!;
  });
  fireEvent.click(option);
  expect(input.value).toBe("`Name`");
  expect(input.selectionStart).toBe(6);

  fireEvent.change(input, { target: { value: "ad(1, 2)", selectionStart: 2, selectionEnd: 2 } });
  expect(document.querySelector('[role="option"]')?.textContent).toContain("add()");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input.value).toBe("add(1, 2)");

  fireEvent.change(input, { target: { value: '"Na"', selectionStart: 3, selectionEnd: 3 } });
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  for (const value of ["123", "mul(0.25", "false", "true", "null"]) {
    fireEvent.change(input, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
    expect(input.value).toBe(value);
  }
  fireEvent.change(input, { target: { value: "nonexistent", selectionStart: 11, selectionEnd: 11 } });
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
  const next = "eq(`Name`, Na";
  fireEvent.change(input, { target: { value: next + ")", selectionStart: next.length, selectionEnd: next.length } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input.value).toBe("eq(`Name`, `Name`)");
  fireEvent.change(input, { target: { value: "gt", selectionStart: 2, selectionEnd: 2 } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(document.querySelector('[role="option"][aria-selected="true"] span')?.textContent).toBe("gte()");
  fireEvent.keyDown(input, { key: "Tab" });
  expect(input.value).toBe("gte()");
});

it("inserts an escaped ID for duplicate field names", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const handle = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
  const registry = await handle.extensions!.formulas!.getFormulaRegistry();
  function Editor() {
    const [text, setText] = useState("");
    return (
      <FormulaSuggestions
        inputId="expression"
        text={text}
        setText={setText}
        registry={registry}
        disabled={false}
        fields={[
          { name: "Duplicate", columnId: 'id"1' },
          { name: "Duplicate", columnId: "id2" },
        ]}
      />
    );
  }
  render(<Editor />);
  const input = document.querySelector("textarea")!;
  fireEvent.change(input, { target: { value: "Du", selectionStart: 2, selectionEnd: 2 } });
  fireEvent.click(document.querySelector('[role="option"]')!);
  expect(input.value).toBe(`@${JSON.stringify('id"1')}`);
});

it("opens the requested formula column rather than the first formula", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  const handle = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
  const formulas = handle.extensions!.formulas!;
  for (const [name, value] of [
    ["First", "1"],
    ["Second", "2"],
  ] as const) {
    const { schemaRevision } = await handle.describeTable(tableId);
    await formulas.saveFormula(
      tableId,
      {
        name,
        expr: { kind: "literal", type: "integer", value },
        registryVersion: "registry-1",
        expectedSchemaRevision: schemaRevision,
      },
      ctx()
    );
  }
  const schema = await handle.describeTable(tableId);
  const column = schema.columns.find(({ name }) => name === "Second")!;
  render(
    <FormulaEditor
      tableId={tableId}
      readView={() => ({})}
      columns={schema.columns}
      formulas={formulas}
      schemaRevision={schema.schemaRevision}
      initialColumnId={column.id}
      beginTypeChange={vi.fn()}
      onClose={vi.fn()}
    />
  );
  expect(document.querySelector("h2")?.textContent).toContain(column.name);
  expect(
    document.querySelector<HTMLTextAreaElement>('[data-slot="docblocks/database-formula-expression"]')?.value
  ).toBe("2");
});
