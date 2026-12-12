// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useState } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder, filterIsComplete } from "../src/database/filter-builder";

const INTEGER_COLUMN: BridgeColumn = { id: "amount", name: "Amount", type: "bigint", exactNumber: "integer" };
const NUMERIC_COLUMN: BridgeColumn = { ...INTEGER_COLUMN, type: "custom-decimal", exactNumber: "numeric" };
const CLASSIC_COLUMN: BridgeColumn = { id: "amount", name: "Amount", type: "bigint" };

function filter(column: BridgeColumn, op: string, value?: unknown): DatabaseFilterPayload {
  return { logic: "and", conditions: [{ columnId: column.id, op, value }] };
}

function openFilter(column: BridgeColumn, op: string, initial?: unknown) {
  const columns = [column];
  const onApply = vi.fn<(payload: DatabaseFilterPayload) => void>();
  function Harness() {
    const [payload, setPayload] = useState(() => filter(column, op, initial));
    const apply = () => onApply(payload);
    return (
      <>
        <FilterBuilder value={payload} columns={columns} onChange={setPayload} />
        <button type="button" disabled={!filterIsComplete(payload, columns)} onClick={apply}>
          Apply
        </button>
      </>
    );
  }
  render(<Harness />);
  return { onApply, apply: screen.getByRole<HTMLButtonElement>("button", { name: "Apply" }) };
}

function valueInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>("[data-slot='docblocks/filter-value']")!;
}

function enter(value: string) {
  fireEvent.change(valueInput(), { target: { value } });
}

function paste(text: string) {
  valueInput().select();
  const nativeInsertion = fireEvent.paste(valueInput(), { clipboardData: { getData: () => text } });
  // jsdom does not perform native insertion after the paste event.
  if (nativeInsertion) enter(text.replace(/[\r\n]/g, ""));
}

afterEach(() => cleanup());

it.each([
  { column: INTEGER_COLUMN, text: "9223372036854775807" },
  { column: INTEGER_COLUMN, text: "-9223372036854775808" },
  { column: NUMERIC_COLUMN, text: "9007199254740993.000000000000000001" },
])("applies an exact scalar without changing its digits: $text", ({ column, text }) => {
  const { apply, onApply } = openFilter(column, "is");
  enter(text);
  expect(apply.disabled).toBe(false);
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(column, "is", text));
});

it.each(["-", "1.", "+1", "01", "1e3", "1.20", " 1", "1 ", "0." + "1".repeat(129)])(
  "keeps an invalid numeric draft visible and blocks Apply instead of using the previous value: %j",
  (draft) => {
    const { apply, onApply } = openFilter(NUMERIC_COLUMN, "is", "7");
    enter(draft);
    expect(valueInput().value).toBe(draft);
    expect(apply.disabled).toBe(true);
    fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();
    enter("7.1");
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith(filter(NUMERIC_COLUMN, "is", "7.1"));
  }
);

it.each(["12e3", "1 234", "12\n34"])("does not apply a different operand when pasting %j", (text) => {
  const { apply, onApply } = openFilter(INTEGER_COLUMN, "is", "7");
  paste(text);
  expect(apply.disabled).toBe(true);
  fireEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
  paste("9007199254740993");
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(INTEGER_COLUMN, "is", "9007199254740993"));
});

it("applies between only with two canonical bounds", () => {
  const { apply, onApply } = openFilter(INTEGER_COLUMN, "between");
  enter("9007199254740992");
  expect(apply.disabled).toBe(true);
  enter("9007199254740992, 9007199254740993");
  expect(apply.disabled).toBe(false);
  enter("9007199254740992, 9007199254740993, 9007199254740994");
  expect(apply.disabled).toBe(true);
  enter("9007199254740992, 9223372036854775808");
  expect(apply.disabled).toBe(true);
  enter("9007199254740992, 9007199254740993");
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(INTEGER_COLUMN, "between", ["9007199254740992", "9007199254740993"]));
});

it.each(["in", "not in"])("preserves the comma draft and applies every canonical list operand for %s", (op) => {
  const column = { ...NUMERIC_COLUMN, operators: [op] };
  const { apply, onApply } = openFilter(column, op);
  enter("9007199254740993.000000000000000001,");
  expect(valueInput().value).toBe("9007199254740993.000000000000000001,");
  expect(apply.disabled).toBe(true);
  enter("9007199254740993.000000000000000001, -0.5");
  expect(apply.disabled).toBe(false);
  enter("9007199254740993.000000000000000001, , -0.5");
  expect(apply.disabled).toBe(true);
  enter("9007199254740993.000000000000000001, -0.5");
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(column, op, ["9007199254740993.000000000000000001", "-0.5"]));
});

it("clears an invalid draft when changing exact operators", () => {
  openFilter(INTEGER_COLUMN, "is");
  enter("-");
  expect(valueInput().value).toBe("-");
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/filter-operator']")!);
  fireEvent.click(
    document.querySelector<HTMLElement>("[data-slot='docblocks/filter-operator-option'][data-operator='between']")!
  );
  expect(valueInput().value).toBe("");
});

it.each([
  ["is", 3],
  ["is", "1.5"],
  ["is", ["3"]],
  ["between", "3"],
  ["between", ["3", 4]],
  ["in", ["3", ""]],
  ["not in", "3"],
])("rejects malformed operands already in a nested draft: %s %j", (op, value) => {
  const column = { ...INTEGER_COLUMN, operators: [op] };
  const draft: DatabaseFilterPayload = { logic: "and", conditions: [], groups: [filter(column, op, value)] };
  expect(filterIsComplete(draft, [column])).toBe(false);
});

it("does not apply an exact predicate for an operator absent from the column catalog", () => {
  const { apply, onApply } = openFilter(INTEGER_COLUMN, "in", ["3"]);
  expect(apply.disabled).toBe(true);
  fireEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
});

it("applies a valueless exact predicate", () => {
  const { apply, onApply } = openFilter(INTEGER_COLUMN, "empty");
  expect(document.querySelector("[data-slot='docblocks/filter-value']")).toBeNull();
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(INTEGER_COLUMN, "empty"));
});

it("uses the declared list shape for a custom exact operator", () => {
  const column = {
    ...INTEGER_COLUMN,
    exactOperators: [{ id: "matches_any", valueKind: "list" }],
  } satisfies BridgeColumn;
  const { apply, onApply } = openFilter(column, "matches_any");
  enter("9007199254740993, 9223372036854775808");
  expect(apply.disabled).toBe(true);
  enter("9007199254740993, -3");
  expect(apply.disabled).toBe(false);
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(column, "matches_any", ["9007199254740993", "-3"]));
  expect(filterIsComplete(filter(column, "matches_any", "3"), [column])).toBe(false);
  expect(filterIsComplete(filter(column, "is", "3"), [column])).toBe(false);
});

it.each(["in", "empty"])("uses the declared scalar shape rather than inferring it from %s", (op) => {
  const column = {
    ...INTEGER_COLUMN,
    operators: [op],
    exactOperators: [{ id: op, valueKind: "scalar" }],
  } satisfies BridgeColumn;
  const { apply, onApply } = openFilter(column, op);
  enter("3, 4");
  expect(apply.disabled).toBe(true);
  enter("9007199254740993");
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(column, op, "9007199254740993"));
});

it("does not render a value for a custom valueless operator or apply it with a stale operand", () => {
  const column = {
    ...INTEGER_COLUMN,
    exactOperators: [{ id: "is_default", valueKind: "none" }],
  } satisfies BridgeColumn;
  const { apply, onApply } = openFilter(column, "is_default");
  expect(document.querySelector("[data-slot='docblocks/filter-value']")).toBeNull();
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(column, "is_default"));
  expect(filterIsComplete(filter(column, "is_default", "3"), [column])).toBe(false);
});

it("continues to apply a JavaScript number for an unmarked bigint column", () => {
  const { apply, onApply } = openFilter(CLASSIC_COLUMN, "is");
  enter("123");
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(filter(CLASSIC_COLUMN, "is", 123));
});
