import { fireEvent, waitFor } from "@testing-library/react";
import { expect } from "vitest";

async function openFormulaMenu(edit = false) {
  const trigger = edit
    ? '[data-slot="docblocks/database-header-cell"]:has([data-slot="docblocks/database-formula-icon"]) [data-slot="docblocks/database-column-menu"]'
    : '[data-slot="docblocks/database-add-column-trigger"]';
  await waitFor(() => expect(document.querySelector(trigger)).not.toBeNull());
  fireEvent.pointerDown(document.querySelector(trigger)!, { button: 0, ctrlKey: false });
}

async function openFormulaEditor(edit = false) {
  await openFormulaMenu(edit);
  const item = edit ? '[data-slot="docblocks/database-column-edit-formula"]' : '[data-column-entry="formula"]';
  await waitFor(() => expect(document.querySelector(item)).not.toBeNull());
  fireEvent.click(document.querySelector(item)!);
  await waitFor(() =>
    expect(document.querySelector('[data-slot="docblocks/database-formula-expression"]')).not.toBeNull()
  );
}

export { openFormulaMenu, openFormulaEditor };
