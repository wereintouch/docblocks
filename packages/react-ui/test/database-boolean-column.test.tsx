// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The boolean column's create spec: the wire column stands NOT NULL (a
// boolean cell is always a checkbox — the emptiness checks / the empty value
// stand nowhere in its catalog), while the other types stay nullable.

// The add-column menu's open gesture drives the popper through the pointer
// API (setPointerCapture / hasPointerCapture), which jsdom does not
// implement.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

const CREATED_AT = "2026-10-10T00:00:00.000Z";

/** Polls the condition over the settled frames (the bridge's async writes). */
async function until(condition: () => unknown | Promise<unknown>, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

describe("the boolean column's create (the NOT NULL wire stand)", () => {
  it("creates the column non-nullable while the other types stay nullable", async () => {
    const bridge = createMemoryDatabaseBridge();
    const ctx = () => newMutationContext();
    const table = await bridge.createTable({ name: "Flags" }, ctx());
    const tableId = table.result.id;
    await bridge.createColumn(tableId, { column: { name: "Title", type: "text", position: 0, nullable: true } }, ctx());

    const doc = createDoc({ id: "doc-boolean-column", createdAt: CREATED_AT });
    doc.insertBlock("database", { tableId });
    render(
      <EditorProvider doc={doc} databaseBridge={bridge}>
        <Editor />
      </EditorProvider>
    );
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");

    const createColumn = async (entry: string) => {
      const trigger = document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-trigger']")!;
      fireEvent.pointerDown(trigger, { clientX: 10, clientY: 5 });
      fireEvent.pointerUp(trigger, { clientX: 10, clientY: 5 });
      fireEvent.click(trigger);
      await until(() => document.querySelector(`[data-column-entry='${entry}']`) !== null, "the add-column menu");
      fireEvent.click(document.querySelector<HTMLElement>(`[data-column-entry='${entry}']`)!);
      await until(
        () => document.querySelector("[data-slot='docblocks/database-add-column-form']") !== null,
        "the create form"
      );
      fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-create']")!);
    };

    await createColumn("checkbox");
    await until(async () => (await bridge.describeTable(tableId)).columns.length === 2, "the boolean's create");
    const done = (await bridge.describeTable(tableId)).columns.find((column) => column.name === "Checkbox");
    expect(done).toMatchObject({ type: "boolean", position: 1, nullable: false });
    await until(
      () => document.querySelector("[data-slot='docblocks/database-add-column-form']") === null,
      "the form's close"
    );

    await createColumn("text");
    await until(async () => (await bridge.describeTable(tableId)).columns.length === 3, "the text's create");
    const notes = (await bridge.describeTable(tableId)).columns.find((column) => column.name === "Text");
    expect(notes).toMatchObject({ type: "text", position: 2, nullable: true });
  });
});
