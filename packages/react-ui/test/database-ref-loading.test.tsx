// @vitest-environment jsdom
// The ref columns' first load (the enum / the row link): the cell stands a
// skeleton until the ref table's data lands — the raw row id never renders
// over the load. A loaded-but-missing id (a deleted linked row / a failed
// ref load) keeps the lenient raw stand. The filter's value picker stands
// the same skeleton instead of the raw id.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder } from "../src/database/filter-builder";
import { refEntryKey } from "../src/database/grid/use-ref-tables";
import type { RefTableDataMap } from "../src/database/grid/use-ref-tables";
import { newMutationContext } from "../src/database/use-database-table";
import { DocblocksI18nProvider } from "../src/i18n";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => cleanup());

function ctx(): MutationContext {
  return newMutationContext();
}

async function until(condition: () => unknown, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

/** The dict table (Alpha / Beta) + the data table whose single row holds
 *  the enum value `value` (the first option's id by default). */
async function seedRefTables(bridge: DatabaseBridge, value?: string) {
  const dictId = (await bridge.createTable({ name: "Dict" }, ctx())).result.id;
  const dictName = (
    await bridge.createColumn(dictId, { column: { name: "Name", type: "text", position: 0, nullable: true } }, ctx())
  ).result.id;
  const options = (
    await bridge.batchRows(
      dictId,
      {
        ops: [
          { op: "create", row: { [dictName]: "Alpha" }, beforeRowId: null },
          { op: "create", row: { [dictName]: "Beta" }, beforeRowId: null },
        ],
      },
      ctx()
    )
  ).result.rows;
  const dataId = (await bridge.createTable({ name: "Data" }, ctx())).result.id;
  const enumColumn = (
    await bridge.createColumn(
      dataId,
      {
        column: {
          name: "st",
          type: "text",
          position: 0,
          nullable: true,
          reference: { kind: "enum", tableId: dictId, many: false, displayColumnId: dictName },
        },
      },
      ctx()
    )
  ).result;
  await bridge.batchRows(
    dataId,
    { ops: [{ op: "create", row: { [enumColumn.id]: value ?? options[0]!.id }, beforeRowId: null }] },
    ctx()
  );
  const column: BridgeColumn = {
    id: enumColumn.id,
    name: "st",
    type: "text",
    refKind: "enum",
    refTableId: dictId,
    refDisplayColumn: dictName,
  };
  return { dictId, dataId, column, alphaId: options[0]!.id };
}

/** The bridge with the dict table's snapshots held until `release`. */
function gatedBridge(bridge: DatabaseBridge, gatedTableId: string) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gated: DatabaseBridge = {
    ...bridge,
    snapshotTable: async (tableId, query) => {
      if (tableId === gatedTableId) await gate;
      return bridge.snapshotTable(tableId, query);
    },
  };
  return { gated, release: () => release() };
}

describe("the ref columns' first load", () => {
  it("stands a skeleton until the ref table's data lands (the raw row id never renders)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { dictId, dataId, column, alphaId } = await seedRefTables(bridge);
    const { gated, release } = gatedBridge(bridge, dictId);
    render(<DatabaseTable bridge={gated} tableId={dataId} />);

    const cell = () =>
      document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${column.id}']`)!;
    await until(
      () => document.querySelector(`[data-slot='docblocks/database-cell'][data-column-id='${column.id}']`) !== null,
      "the grid"
    );
    // The load stands: the cell's chip is a skeleton, the raw id absent.
    expect(cell().querySelector("[data-slot='docblocks/database-ref-chip-loading']")).not.toBeNull();
    expect(cell().textContent).not.toContain(alphaId);

    // The open picker's list stands the skeleton rows too (the raw option
    // ids never render in the list over the load).
    fireEvent.doubleClick(cell());
    await until(
      () => document.querySelector("[data-slot='docblocks/database-picker-loading']") !== null,
      "the picker's skeleton"
    );
    expect(document.body.textContent).not.toContain(alphaId);
    fireEvent.keyDown(document.body, { key: "Escape" });

    release();
    await until(() => cell().textContent?.includes("Alpha") === true, "the loaded label");
    expect(cell().querySelector("[data-slot='docblocks/database-ref-chip-loading']")).toBeNull();
    expect(cell().textContent).not.toContain(alphaId);
  });

  it("keeps the lenient raw stand over a loaded-but-missing row id", async () => {
    const bridge = createMemoryDatabaseBridge();
    const missing = "00000000-0000-8000-8000-000000000000";
    const { dictId, dataId, column } = await seedRefTables(bridge, missing);
    const { gated, release } = gatedBridge(bridge, dictId);
    render(<DatabaseTable bridge={gated} tableId={dataId} />);

    const cell = () =>
      document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${column.id}']`)!;
    await until(
      () => document.querySelector(`[data-slot='docblocks/database-cell'][data-column-id='${column.id}']`) !== null,
      "the grid"
    );
    expect(cell().querySelector("[data-slot='docblocks/database-ref-chip-loading']")).not.toBeNull();

    release();
    await until(() => cell().querySelector("[data-slot='docblocks/database-ref-chip-loading']") === null, "the load");
    expect(cell().querySelector("[data-slot='docblocks/database-ref-chip']")?.textContent).toBe(missing);
  });

  it("stands the row-link cell's trigger as a skeleton until the linked table lands", async () => {
    const bridge = createMemoryDatabaseBridge();
    const linkedId = (await bridge.createTable({ name: "Linked" }, ctx())).result.id;
    const linkedName = (
      await bridge.createColumn(
        linkedId,
        { column: { name: "Title", type: "text", position: 0, nullable: true } },
        ctx()
      )
    ).result.id;
    const target = (
      await bridge.batchRows(
        linkedId,
        { ops: [{ op: "create", row: { [linkedName]: "Linked one" }, beforeRowId: null }] },
        ctx()
      )
    ).result.rows[0]!;
    const dataId = (await bridge.createTable({ name: "Data" }, ctx())).result.id;
    const link = (
      await bridge.createColumn(
        dataId,
        {
          column: {
            name: "link",
            type: "text",
            position: 0,
            nullable: true,
            reference: { kind: "row", tableId: linkedId, many: false, displayColumnId: linkedName },
          },
        },
        ctx()
      )
    ).result;
    await bridge.batchRows(
      dataId,
      { ops: [{ op: "create", row: { [link.id]: target.id }, beforeRowId: null }] },
      ctx()
    );

    const { gated, release } = gatedBridge(bridge, linkedId);
    render(<DatabaseTable bridge={gated} tableId={dataId} />);
    const cell = () =>
      document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${link.id}']`)!;
    await until(
      () => document.querySelector(`[data-slot='docblocks/database-cell'][data-column-id='${link.id}']`) !== null,
      "the grid"
    );
    expect(cell().querySelector("[data-slot='docblocks/database-ref-cell-loading']")).not.toBeNull();
    expect(cell().textContent).not.toContain(target.id);

    release();
    await until(() => cell().textContent?.includes("Linked one") === true, "the linked label");
    expect(cell().querySelector("[data-slot='docblocks/database-ref-cell-loading']")).toBeNull();
    expect(cell().textContent).not.toContain(target.id);
  });

  it("stands the filter's value trigger as a skeleton until the ref data lands", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { column, alphaId } = await seedRefTables(bridge);
    const key = refEntryKey({ tableId: column.refTableId!, displayColumn: column.refDisplayColumn });
    const loadingMap: RefTableDataMap = { [key]: { rowIds: [], displays: {}, colors: {}, loading: true } };
    const loadedMap: RefTableDataMap = {
      [key]: { rowIds: [alphaId], displays: { [alphaId]: "Alpha" }, colors: {} },
    };
    const value = { logic: "and" as const, conditions: [{ columnId: column.id, op: "is", value: alphaId }] };
    const { rerender } = render(
      <DocblocksI18nProvider>
        <FilterBuilder value={value} columns={[column]} onChange={() => undefined} refTableData={loadingMap} />
      </DocblocksI18nProvider>
    );
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().querySelector("[data-slot='docblocks/filter-value-loading']")).not.toBeNull();
    expect(trigger().textContent).not.toContain(alphaId);

    rerender(
      <DocblocksI18nProvider>
        <FilterBuilder value={value} columns={[column]} onChange={() => undefined} refTableData={loadedMap} />
      </DocblocksI18nProvider>
    );
    expect(trigger().querySelector("[data-slot='docblocks/filter-value-loading']")).toBeNull();
    expect(trigger().textContent).toBe("Alpha");
  });
});
