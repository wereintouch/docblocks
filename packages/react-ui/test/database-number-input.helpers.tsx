// The number cell's edit-input tests' shared stand: the bridge's seed over
// the text / integer / two-decimal / unsigned columns, the grid's render,
// the cell's open, and the typed gestures.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { fireEvent, render } from "@testing-library/react";
import { beforeAll, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { ColumnCreateInput, DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

const CREATED_AT = "2026-10-10T00:00:00.000Z";

type TestDoc = ReturnType<typeof createDoc>;
type MemoryBridge = ReturnType<typeof createMemoryDatabaseBridge>;

/** The write context (a fresh operation id per call). */
function ctx(): MutationContext {
  return newMutationContext();
}

async function settleGrid(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

interface Seeded {
  bridge: MemoryBridge;
  tableId: string;
  columns: { title: string; n: string; dec: string; unsigned: string };
  rowId: string;
}

/** The grid's tables over a fresh bridge: the text / the integer / the
 *  two-decimal / the unsigned-integer columns and one row. */
async function seedGrid(bridge: MemoryBridge): Promise<Seeded> {
  const table = await bridge.createTable({ name: "Demo" }, ctx());
  const tableId = table.result.id;
  const create = async (
    name: string,
    position: number,
    spec: Omit<ColumnCreateInput["column"], "name" | "position" | "nullable">
  ) => (await bridge.createColumn(tableId, { column: { name, position, nullable: true, ...spec } }, ctx())).result.id;
  const title = await create("Title", 0, { type: "text" });
  const n = await create("N", 1, { type: "integer" });
  const dec = await create("Dec", 2, { type: "numeric", numberDisplay: { decimals: 2 } });
  const unsigned = await create("Unsigned", 3, {
    type: "integer",
    numberDisplay: { allowNegative: false },
  });
  const rows = await bridge.batchRows(
    tableId,
    {
      ops: [
        {
          op: "create",
          row: { [title]: "a", [n]: 7, [dec]: 1.2, [unsigned]: 3 },
          beforeRowId: null,
        },
      ],
    },
    ctx()
  );
  return { bridge, tableId, columns: { title, n, dec, unsigned }, rowId: rows.result.rows[0]!.id };
}

/** The grid on a fresh bridge (the doc's database block over the table). */
async function renderGrid(): Promise<{ doc: TestDoc; seeded: Seeded }> {
  const bridge = createMemoryDatabaseBridge();
  const seeded = await seedGrid(bridge);
  const doc = createDoc({ id: "doc-num", createdAt: CREATED_AT });
  doc.insertBlock("database", { tableId: seeded.tableId });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge as DatabaseBridge}>
      <Editor />
    </EditorProvider>
  );
  await settleGrid();
  return { doc, seeded };
}

function cellAt(col: number): HTMLElement {
  const cell = document.querySelector<HTMLElement>(
    `[data-slot='docblocks/database-cell'][data-row='0'][data-col='${col}']`
  );
  if (cell === null) throw new Error(`the grid stands no cell at the column ${col}`);
  return cell;
}

/** Open the cell's edit input (the press's selection + the double press). */
async function openCell(col: number): Promise<HTMLInputElement> {
  const cell = cellAt(col);
  fireEvent.pointerDown(cell, { button: 0, clientX: 10, clientY: 5 });
  await settleGrid();
  fireEvent.doubleClick(cell);
  await settleGrid();
  const input = cell.querySelector<HTMLInputElement>("[data-slot='docblocks/database-cell-input']");
  if (input === null) throw new Error(`the cell at the column ${col} stands no edit input`);
  return input;
}

async function cellValue(seeded: Seeded, column: string): Promise<unknown> {
  const page = await seeded.bridge.snapshotTable(seeded.tableId, {});
  return page.page.rows[0]?.cells[column] ?? null;
}

/** The typed character's stand (false = the input rejected it). */
function typeKey(input: HTMLInputElement, key: string): boolean {
  return fireEvent.keyDown(input, { key });
}

/** The typed character's stand over the caret (the selection's set + the
 * keydown — the caret's position's stand). */
function typeKeyAt(input: HTMLInputElement, key: string, start: number, end = start): boolean {
  input.setSelectionRange(start, end);
  return fireEvent.keyDown(input, { key });
}

/** The change over the field (the browser's own input stand). */
function typeChange(input: HTMLInputElement, value: string): void {
  fireEvent.change(input, { target: { value } });
}

export { cellAt, cellValue, openCell, renderGrid, settleGrid, typeChange, typeKey, typeKeyAt };
export type { Seeded };
