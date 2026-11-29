// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, EnumOptionInput, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The enum catalog's consumer contract: the column's create stands ONE
// `createColumn` with `enumOptions` (the client creates and names no
// catalog structures), and the catalog's display / color columns stand by
// the reference's ids — never by the `name` / `color` convention.

// The add-column menu's open gesture and the column menu drive the poppers
// through the pointer API, which jsdom does not implement.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

const CREATED_AT = "2026-10-10T00:00:00.000Z";

function ctx(): MutationContext {
  return newMutationContext();
}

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

function renderGrid(bridge: DatabaseBridge, tableId: string) {
  const doc = createDoc({ id: "doc-enum-catalog", createdAt: CREATED_AT });
  doc.insertBlock("database", { tableId });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge}>
      <Editor />
    </EditorProvider>
  );
}

/** Drives the add-column form: the menu's enum entry, the options, the
 *  name, the create's press. */
async function createEnumColumn(options: string[], name: string) {
  const trigger = document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-trigger']")!;
  fireEvent.pointerDown(trigger, { clientX: 10, clientY: 5 });
  fireEvent.pointerUp(trigger, { clientX: 10, clientY: 5 });
  fireEvent.click(trigger);
  await until(() => document.querySelector("[data-column-entry='enum']") !== null, "the add-column menu");
  fireEvent.click(document.querySelector<HTMLElement>("[data-column-entry='enum']")!);
  await until(
    () => document.querySelector("[data-slot='docblocks/database-enum-options']") !== null,
    "the create form"
  );
  for (const option of options) {
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-enum-option-add']")!);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const inputs = document.querySelectorAll<HTMLInputElement>("[data-slot='docblocks/database-enum-option-name']");
    fireEvent.change(inputs[inputs.length - 1]!, { target: { value: option } });
  }
  fireEvent.change(document.querySelector<HTMLInputElement>("[data-slot='docblocks/database-add-column-name']")!, {
    target: { value: name },
  });
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-create']")!);
}

describe("the enum catalog's consumer contract (the create's enumOptions + the reference's declared ids)", () => {
  it("stands one createColumn with the options and creates no catalog structures itself", async () => {
    const bridge = createMemoryDatabaseBridge();
    const table = await bridge.createTable({ name: "Tasks" }, ctx());
    const tableId = table.result.id;
    await bridge.createColumn(tableId, { column: { name: "Title", type: "text", position: 0, nullable: true } }, ctx());
    // The recording wrapper: every catalog's structure would cross it.
    const created: { columns: number; tables: number; batches: number } = { columns: 0, tables: 0, batches: 0 };
    const createColumnInputs: Array<{ enumOptions?: EnumOptionInput[] }> = [];
    const recording: DatabaseBridge = {
      ...bridge,
      createTable: async (input, context) => {
        created.tables += 1;
        return bridge.createTable(input, context);
      },
      createColumn: async (id, input, context) => {
        created.columns += 1;
        createColumnInputs.push({ enumOptions: input.enumOptions });
        return bridge.createColumn(id, input, context);
      },
      batchRows: async (id, input, context) => {
        created.batches += 1;
        return bridge.batchRows(id, input, context);
      },
    };
    renderGrid(recording, tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");

    await createEnumColumn(["todo", "done"], "Status");
    await until(async () => (await bridge.describeTable(tableId)).columns.length === 2, "the column's create");
    // The client created nothing: one column create, no table / row ops.
    expect(created).toEqual({ columns: 1, tables: 0, batches: 0 });
    expect(createColumnInputs[0]?.enumOptions).toEqual([{ name: "todo" }, { name: "done" }]);
    // The consumer's catalog ids stand the schema (the ids are never the
    // package's).
    const schema = await bridge.describeTable(tableId);
    const column = schema.columns.find((entry) => entry.name === "Status")!;
    expect(column.reference?.tableId).toBeTruthy();
    expect(column.reference?.displayColumnId).toBeTruthy();
    expect(column.reference?.colorColumnId).toBeTruthy();
  });

  it("reads the catalog's label / color by the declared ids (a dictionary without the name / color convention)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const table = await bridge.createTable({ name: "Tasks" }, ctx());
    const tableId = table.result.id;
    const title = await bridge.createColumn(
      tableId,
      { column: { name: "Title", type: "text", position: 0, nullable: true } },
      ctx()
    );
    // The consumer's dictionary: the columns' names are arbitrary; the
    // reference declares which ones are the label / the color.
    const dictionary = await bridge.createTable({ name: "Moods", system: true }, ctx());
    const label = await bridge.createColumn(
      dictionary.result.id,
      { column: { name: "label", type: "text", position: 0, nullable: true } },
      ctx()
    );
    const tint = await bridge.createColumn(
      dictionary.result.id,
      { column: { name: "tint", type: "text", position: 1, nullable: true } },
      ctx()
    );
    const option = await bridge.batchRows(
      dictionary.result.id,
      {
        ops: [{ op: "create", row: { [label.result.id]: "calm", [tint.result.id]: "#aabbcc" }, beforeRowId: null }],
      },
      ctx()
    );
    const optionId = option.result.rows[0]!.id;
    const mood = await bridge.createColumn(
      tableId,
      {
        column: {
          name: "Mood",
          type: "text",
          position: 1,
          nullable: true,
          reference: {
            kind: "enum",
            tableId: dictionary.result.id,
            many: false,
            displayColumnId: label.result.id,
            colorColumnId: tint.result.id,
          },
        },
      },
      ctx()
    );
    const row = await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [title.result.id]: "one", [mood.result.id]: optionId }, beforeRowId: null }] },
      ctx()
    );
    expect(row.result.rows[0]?.cells[mood.result.id]).toBe(optionId);

    renderGrid(bridge, tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    const chip = () =>
      document.querySelector<HTMLElement>(
        `[data-slot='docblocks/database-cell'][data-column-id='${mood.result.id}'] [data-slot='docblocks/database-ref-chip']`
      );
    await until(() => (chip()?.textContent ?? "") === "calm", "the chip's label");
    // The declared color column's hex stands the chip's background (the
    // `tint` column, never a `color` name).
    expect(chip()!.style.backgroundColor).toBe("rgb(170, 187, 204)");

    // The options' edit reads / writes the declared display column (the
    // `label` one): the form's prefill stands the label, the save lands
    // the `label` cell's diff.
    fireEvent.pointerDown(
      document.querySelector<HTMLElement>(
        `[data-column-id="${mood.result.id}"] [data-slot="docblocks/database-column-menu"]`
      )!,
      { clientX: 10, clientY: 5 }
    );
    await until(
      () => document.querySelector("[data-slot='docblocks/database-column-edit-options']") !== null,
      "the column menu"
    );
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-column-edit-options']")!);
    await until(
      () => document.querySelector("[data-slot='docblocks/database-enum-option-name']") !== null,
      "the edit form"
    );
    const optionName = () =>
      document.querySelector<HTMLInputElement>("[data-slot='docblocks/database-enum-option-name']")!;
    expect(optionName().value).toBe("calm");
    fireEvent.change(optionName(), { target: { value: "quiet" } });
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-create']")!);
    await until(async () => {
      const page = await bridge.snapshotTable(dictionary.result.id, {});
      return page.page.rows[0]?.cells[label.result.id] === "quiet";
    }, "the label's save");
    // The color column's cell stands untouched by the label's diff.
    const saved = (await bridge.snapshotTable(dictionary.result.id, {})).page.rows[0]!;
    expect(saved.cells[tint.result.id]).toBe("#aabbcc");
  });
});
