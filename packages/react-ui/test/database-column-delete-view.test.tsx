// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";
import type { DatabaseBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, MutationContext, PageQuery } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// A column's delete fixes the view's params BEFORE the bridge call: the
// filter conditions / the sort keys / the column view attrs over the
// deleted column drop in the same action, so the delete event's refetch
// (and every client over the doc sync) never sends the unknown column to
// the consumer.

// The header menu drives the poppers through the pointer API, which jsdom
// does not implement.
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

type TestBridge = ReturnType<typeof createMemoryDatabaseBridge>;

async function seed(bridge: TestBridge) {
  const table = await bridge.createTable({ name: "Tasks" }, ctx());
  const tableId = table.result.id;
  const title = await bridge.createColumn(
    tableId,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const count = await bridge.createColumn(
    tableId,
    { column: { name: "Count", type: "integer", position: 1, nullable: true } },
    ctx()
  );
  for (const [label, value] of [
    ["alpha", 1],
    ["beta", 2],
    ["gamma", 3],
  ] as const) {
    await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [title.result.id]: label, [count.result.id]: value }, beforeRowId: null }] },
      ctx()
    );
  }
  return { tableId, titleId: title.result.id, countId: count.result.id };
}

describe("the column's delete over the view state", () => {
  it("drops the column from the filter, the sort, the order and the widths before the bridge call", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    const queries: PageQuery[] = [];
    const recording: DatabaseBridge = {
      ...bridge,
      snapshotTable: async (tableId, query) => {
        queries.push(query);
        return bridge.snapshotTable(tableId, query);
      },
    };
    const doc = createDoc({ id: "doc-column-view", createdAt: CREATED_AT });
    const blockId = doc.insertBlock("database", {
      tableId: seeded.tableId,
      filter: {
        logic: "and",
        conditions: [
          { columnId: seeded.countId, op: "is", value: 2 },
          { columnId: seeded.titleId, op: "contains", value: "a" },
        ],
      },
      sort: [{ columnId: seeded.countId, direction: "desc" }],
      columnOrder: [seeded.titleId, seeded.countId],
      columnWidths: [120, 200],
    });
    render(
      <EditorProvider doc={doc} databaseBridge={recording}>
        <Editor />
      </EditorProvider>
    );
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    // The filter's stand: the count is 2 AND the title contains "a" —
    // beta only ("alpha" has 1, "gamma" has 3); the sort stands the count
    // desc (one row — the order stands trivially).
    const titleCells = () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          `[data-slot='docblocks/database-cell'][data-column-id='${seeded.titleId}']`
        ),
      ].map((cell) => cell.textContent);
    await until(() => titleCells().length === 1 && titleCells()[0] === "beta", "the filtered rows");

    // The delete: the header menu's destructive item.
    const menuTrigger = document.querySelector<HTMLElement>(
      `[data-column-id="${seeded.countId}"] [data-slot="docblocks/database-column-menu"]`
    )!;
    fireEvent.pointerDown(menuTrigger, { clientX: 10, clientY: 5 });
    fireEvent.pointerUp(menuTrigger, { clientX: 10, clientY: 5 });
    fireEvent.click(menuTrigger);
    await until(() => document.querySelector("[data-destructive]") !== null, "the header menu");
    fireEvent.click(document.querySelector<HTMLElement>("[data-destructive]")!);

    // The deleted column stands gone from the schema, and the view attrs
    // stand pruned in the document.
    await until(async () => (await bridge.describeTable(seeded.tableId)).columns.length === 1, "the delete");
    await until(() => {
      const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
      return attrs.filter?.conditions.length === 1 && (attrs.sort?.length ?? 0) === 0;
    }, "the view's prune");
    const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
    expect(attrs.filter).toEqual({
      logic: "and",
      conditions: [{ columnId: seeded.titleId, op: "contains", value: "a" }],
    });
    expect(attrs.sort).toEqual([]);
    expect(attrs.columnOrder).toEqual([seeded.titleId]);
    expect(attrs.columnWidths).toEqual([120]);

    // The last query stands clean (no filter / sort over the deleted
    // column): the refetch after the delete does not send the unknown
    // column.
    await until(
      () =>
        titleCells().length === 3 &&
        (() => {
          const last = queries.at(-1);
          return (
            last !== undefined &&
            !JSON.stringify(last.filter ?? {}).includes(seeded.countId) &&
            !JSON.stringify(last.sort ?? []).includes(seeded.countId)
          );
        })(),
      "the unfiltered rows"
    );
  });
});
