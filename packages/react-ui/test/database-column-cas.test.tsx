// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The column patch's CAS: the client sends the column's live revision as
// `expectedRevision`, so a concurrent change rejects the stale patch with
// `conflict` — the hook re-reads the schema and retries once over the fresh
// revision (the user's patch lands on top of the concurrent state, never a
// silent overwrite of unseen data).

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
  const deadline = Date.now() + 3000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

type TestBridge = ReturnType<typeof createMemoryDatabaseBridge>;

async function seed(bridge: TestBridge) {
  const table = await bridge.createTable({ name: "Tasks" }, ctx());
  const tableId = table.result.id;
  const title = await bridge.createColumn(
    tableId,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    ctx()
  );
  await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [title.result.id]: "one" }, beforeRowId: null }] },
    ctx()
  );
  return { tableId, titleId: title.result.id };
}

/** Renders the grid over the table. */
function renderGrid(bridge: DatabaseBridge, tableId: string) {
  const doc = createDoc({ id: "doc-column-cas", createdAt: CREATED_AT });
  const blockId = doc.insertBlock("database", { tableId });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge}>
      <Editor />
    </EditorProvider>
  );
  return { doc, blockId };
}

/** Opens the header's menu and renames the column to `name`. */
async function renameViaHeader(columnId: string, name: string) {
  const trigger = document.querySelector<HTMLElement>(
    `[data-column-id="${columnId}"] [data-slot="docblocks/database-column-menu"]`
  )!;
  fireEvent.pointerDown(trigger, { clientX: 10, clientY: 5 });
  fireEvent.pointerUp(trigger, { clientX: 10, clientY: 5 });
  fireEvent.click(trigger);
  await until(() => document.querySelector("[data-slot='docblocks/database-rename-input']") !== null, "the menu");
  const input = document.querySelector<HTMLInputElement>("[data-slot='docblocks/database-rename-input']")!;
  fireEvent.change(input, { target: { value: name } });
  fireEvent.keyDown(input, { key: "Enter", bubbles: true });
}

describe("the column patch's CAS (the live revision over expectedRevision)", () => {
  it("sends the column's revision on every patch (the rename and the undo's inverse alike)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    const contexts: { expectedRevision?: string }[] = [];
    const recording: DatabaseBridge = {
      ...bridge,
      updateColumn: async (tableId, columnId, patch, context) => {
        contexts.push({ expectedRevision: context.expectedRevision });
        return bridge.updateColumn(tableId, columnId, patch, context);
      },
    };
    renderGrid(recording, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");

    await renameViaHeader(seeded.titleId, "Renamed");
    await until(async () => {
      const description = await bridge.describeTable(seeded.tableId);
      return description.columns[0]?.name === "Renamed";
    }, "the rename");
    expect(contexts.length).toBe(1);
    // The revision the grid read stands the CAS.
    const beforeRename = await bridge.describeTable(seeded.tableId);
    expect(typeof contexts[0]?.expectedRevision).toBe("string");
    expect(beforeRename.columns[0]?.revision).not.toBe(contexts[0]?.expectedRevision);

    // The grid's undo sends the FRESH revision (the rename bumped it): the
    // inverse lands instead of standing a stale conflict. The control
    // enables once the rename's entry lands.
    await until(() => {
      const button = document.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-undo']");
      return button !== null && !button.disabled;
    }, "the undo's entry");
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-undo']")!);
    await until(async () => {
      const description = await bridge.describeTable(seeded.tableId);
      return description.columns[0]?.name === "Title";
    }, "the undo");
    expect(contexts.length).toBe(2);
    const afterUndo = await bridge.describeTable(seeded.tableId);
    expect(contexts[1]?.expectedRevision).toBeTruthy();
    expect(contexts[1]?.expectedRevision).not.toBe(contexts[0]?.expectedRevision);
    expect(afterUndo.columns[0]?.name).toBe("Title");
  });

  it("re-reads the schema and retries once over a concurrent writer's conflict", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    let concurrent = false;
    let conflicts = 0;
    const racing: DatabaseBridge = {
      ...bridge,
      updateColumn: async (tableId, columnId, patch, context) => {
        // The concurrent writer's first effect: the column changes behind
        // the grid's back before the stale patch lands.
        if (!concurrent) {
          concurrent = true;
          await bridge.updateColumn(tableId, columnId, { name: "Other" }, ctx());
        }
        try {
          return await bridge.updateColumn(tableId, columnId, patch, context);
        } catch (error) {
          if ((error as { code?: string }).code === "conflict") conflicts += 1;
          throw error;
        }
      },
    };
    renderGrid(racing, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");

    await renameViaHeader(seeded.titleId, "Mine");
    // The first patch stands stale (the concurrent writer bumped the
    // revision), the hook re-reads and retries: the user's name lands on
    // top of the concurrent state.
    await until(async () => {
      const description = await bridge.describeTable(seeded.tableId);
      return description.columns[0]?.name === "Mine";
    }, "the retried rename");
    expect(conflicts).toBe(1);
    await until(() => {
      const button = document.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-undo']");
      return button !== null && !button.disabled;
    }, "the undo entry");
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-undo']")!);
    await until(async () => (await bridge.describeTable(seeded.tableId)).columns[0]?.name === "Other", "peer name");
    await until(() => {
      const button = document.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-redo']");
      return button !== null && !button.disabled;
    }, "the redo entry");
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-redo']")!);
    await until(async () => (await bridge.describeTable(seeded.tableId)).columns[0]?.name === "Mine", "redo name");
  });
});
