// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The grid's transient error surface: a failed write (the bridge's typed
// rejection) stands an overlay note with the consumer's own message — no
// layout shift, no auto-hide, closed by the reader; the code stands the
// `data-code` hook.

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

/** Renders the grid over the table (the failing bridge wrapper). */
function renderGrid(bridge: DatabaseBridge, tableId: string) {
  const doc = createDoc({ id: "doc-error-note", createdAt: CREATED_AT });
  doc.insertBlock("database", { tableId });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge}>
      <Editor />
    </EditorProvider>
  );
}

/** Opens the header's menu and renames the column to `name` (the failure's
 *  trigger). */
async function renameViaHeader(columnId: string, name: string) {
  // The previous menu's closing wrapper swallows the press — settle it.
  await until(
    () => document.querySelector("[data-slot='docblocks/database-rename-input']") === null,
    "the menu's close"
  );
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
  // The commit keeps the menu open (the rename's result stands the next
  // read): the Escape closes it before the next press.
  fireEvent.keyDown(input, { key: "Escape", bubbles: true });
  await until(
    () => document.querySelector("[data-slot='docblocks/database-rename-input']") === null,
    "the menu's close"
  );
}

describe("the grid's transient error note (a failed write's surface)", () => {
  it("stands the consumer's message over an overlay, closes by the reader, and re-shows a different failure", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    const messages = ["Нет прав на изменение колонки", "Колонку удалил другой участник"];
    let failure = 0;
    const failing: DatabaseBridge = {
      ...bridge,
      updateColumn: async () => {
        throw new BridgeError("forbidden", messages[Math.min(failure, messages.length - 1)]!);
      },
    };
    renderGrid(failing, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    const note = () => document.querySelector<HTMLElement>("[data-slot='docblocks/database-error']");

    await renameViaHeader(seeded.titleId, "Renamed");
    await until(() => note() !== null, "the failure's note");
    // The consumer's own localized text, the machine code over the hook.
    expect(note()!.textContent).toContain(messages[0]);
    expect(note()!.getAttribute("data-code")).toBe("forbidden");
    // The surface is an overlay (the layout stands untouched).
    expect(note()!.className).toContain("absolute");
    expect(note()!.getAttribute("role")).toBe("alert");

    // The reader's close hides the note (no auto-hide stands).
    fireEvent.click(note()!.querySelector<HTMLElement>("[data-slot='docblocks/database-error-dismiss']")!);
    await until(() => note() === null, "the note's close");

    // A different failure's message re-shows the note.
    failure = 1;
    await renameViaHeader(seeded.titleId, "Renamed again");
    await until(() => note() !== null, "the second failure's note");
    expect(note()!.textContent).toContain(messages[1]);
  });
});
