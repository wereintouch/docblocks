// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DatabaseTable, newMutationContext as ctx } from "../src";

const slot = (name: string) => `[data-slot='docblocks/database-${name}']`;
const cell = (c: number) => document.querySelector<HTMLElement>(`${slot("cell")}[data-col='${c}']`)!;
const table = () => document.querySelector<HTMLElement>(slot("table"))!;
const key = (key: string, shiftKey = false) => fireEvent.keyDown(table(), { key, shiftKey });

async function setup(readOnly = false) {
  const bridge = createMemoryDatabaseBridge();
  const id = (await bridge.createTable({ name: "Tasks" }, ctx())).result.id;
  for (const [position, type] of ["text", "integer", "boolean", "email", "user", "rating", "date"].entries()) {
    await bridge.createColumn(id, { column: { name: type, type, position, nullable: true } }, ctx());
  }
  await bridge.batchRows(id, { ops: [{ op: "create", row: {} }] }, ctx());
  const writes = vi.spyOn(bridge, "batchRows");
  render(<DatabaseTable bridge={bridge} tableId={id} readOnly={readOnly} />);
  await waitFor(() => expect(cell(0)).toBeTruthy());
  return writes;
}

function click(target: Element, detail = 1) {
  fireEvent.pointerDown(target, { button: 0 });
  fireEvent.pointerUp(target);
  fireEvent.click(target, { detail });
}

afterEach(cleanup);

it.each([0, 1, 3, 4, 5, 6])("selects then activates column %i with two independent clicks", async (index) => {
  const writes = await setup();
  click(cell(index));
  expect(cell(index).dataset.selected).toBe("true");
  expect(cell(index).dataset.editing).toBeUndefined();
  click(cell(index));
  expect(cell(index).dataset.editing).toBe("true");
  expect(writes).not.toHaveBeenCalled();
});

it("does not activate after dragging, cancelling a pointer, or collapsing a range", async () => {
  const writes = await setup();
  const target = cell(2);
  click(target);
  key("ArrowLeft", true);
  click(target);
  expect(cell(1).dataset.selected).toBeUndefined();
  fireEvent.pointerDown(target, { button: 0, clientX: 1 });
  fireEvent.pointerMove(target, { clientX: 20 });
  fireEvent.pointerUp(target);
  fireEvent.click(target);
  fireEvent.pointerDown(target, { button: 0 });
  fireEvent.pointerCancel(target);
  fireEvent.click(target);
  expect(writes).not.toHaveBeenCalled();
  click(target);
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
});

it("toggles the selected checkbox once per double click, including outside its icon", async () => {
  const writes = await setup();
  const target = cell(2);
  click(target);
  click(target, 2);
  fireEvent.doubleClick(target, { detail: 2 });
  await waitFor(() => expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true"));
  click(target);
  click(target, 2);
  fireEvent.doubleClick(target, { detail: 2 });
  await waitFor(() => expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false"));
  expect(writes).toHaveBeenCalledTimes(2);
});

it("activates only a single selection and leaves the input's arrow keys alone", async () => {
  const writes = await setup();
  click(cell(0));
  key("ArrowRight", true);
  key("Enter");
  expect(document.querySelector('[data-editing="true"]')).toBeNull();
  key("ArrowLeft", true);
  key("ArrowRight");
  key("F2");
  const input = document.querySelector<HTMLInputElement>(slot("cell-input"))!;
  expect(input).toBeTruthy();
  fireEvent.keyDown(input, { key: "ArrowRight" });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(cell(1).dataset.selected).toBe("true");
  expect(cell(1).dataset.editing).toBeUndefined();
  key("ArrowRight");
  key("Enter");
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
});

it("opens a selected text cell with Enter, then commits the draft once and closes on Enter", async () => {
  const writes = await setup();
  click(cell(0));
  key("Enter");
  const editor = screen.getByRole("textbox");
  expect(editor).toBeInstanceOf(HTMLTextAreaElement);
  expect(document.activeElement).toBe(editor);
  expect(writes).not.toHaveBeenCalled();

  const draft = "First line\nSecond line";
  fireEvent.change(editor, { target: { value: draft } });
  const allowDefault = fireEvent.keyDown(editor, { key: "Enter" });
  expect(cell(0).dataset.editing).toBeUndefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(allowDefault).toBe(false);
  expect(cell(0).dataset.selected).toBe("true");
  await waitFor(() => expect(cell(0).textContent).toBe(draft));
  expect(writes).toHaveBeenCalledTimes(1);
});

it.each(["shiftKey", "ctrlKey", "altKey", "metaKey", "isComposing"])(
  "leaves Enter with %s to the text editor without committing",
  async (flag) => {
    const writes = await setup();
    click(cell(0));
    key("Enter");
    const editor = screen.getByRole("textbox");
    fireEvent.change(editor, { target: { value: "Draft" } });

    expect(fireEvent.keyDown(editor, { key: "Enter", [flag]: true })).toBe(true);
    expect(cell(0).dataset.editing).toBe("true");
    expect(document.activeElement).toBe(editor);
    expect(writes).not.toHaveBeenCalled();
  }
);

it("commits the numeric draft and closes on Enter", async () => {
  const writes = await setup();
  click(cell(1));
  key("Enter");
  const editor = screen.getByRole("textbox");
  expect(editor).toBeInstanceOf(HTMLInputElement);
  expect(document.activeElement).toBe(editor);
  fireEvent.change(editor, { target: { value: "42" } });

  fireEvent.keyDown(editor, { key: "Enter" });
  expect(cell(1).dataset.editing).toBeUndefined();
  await waitFor(() => expect(cell(1).textContent).toBe("42"));
  expect(writes).toHaveBeenCalledTimes(1);
});

it("inserts and selects a new row on Shift+Enter when no editor is open", async () => {
  const writes = await setup();
  click(cell(0));
  key("Enter", true);

  const inserted = () => document.querySelector<HTMLElement>(`${slot("cell")}[data-row='1'][data-col='0']`);
  await waitFor(() => expect(inserted()?.dataset.selected).toBe("true"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(writes).toHaveBeenCalledTimes(1);
});

it("does not toggle the selected checkbox on modified clicks", async () => {
  const writes = await setup();
  const target = cell(2);
  click(target);
  for (const modifier of ["shiftKey", "ctrlKey", "altKey", "metaKey"]) {
    fireEvent.pointerDown(target, { button: 0, [modifier]: true });
    fireEvent.pointerUp(target);
    fireEvent.click(target, { detail: 1, [modifier]: true });
  }
  expect(writes).not.toHaveBeenCalled();
});

it("keeps a locked grid inert", async () => {
  const writes = await setup(true);
  click(cell(2));
  click(cell(2));
  key("Enter");
  key("ArrowRight");
  key("F2");
  expect(document.querySelector('[data-editing="true"]')).toBeNull();
  expect(writes).not.toHaveBeenCalled();
});
