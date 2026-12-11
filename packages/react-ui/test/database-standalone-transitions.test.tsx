// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import type { DatabaseTableView } from "../src/database/standalone/models";
import { newMutationContext } from "../src/database/use-database-table";
import { cellOf, headerIds, openHeaderMenu, stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

async function seed(values: string[]) {
  const bridge = createMemoryDatabaseBridge();
  const { result: table } = await bridge.createTable({ name: "Tasks" }, newMutationContext());
  const column = async (name: string, position: number) => {
    const { result } = await bridge.createColumn(
      table.id,
      { column: { name, type: "text", position, nullable: true } },
      newMutationContext()
    );
    return result.id;
  };
  const title = await column("Title", 0);
  const rank = await column("Rank", 1);
  const notes = await column("Notes", 2);
  await bridge.batchRows(
    table.id,
    {
      ops: values.map((value, i) => ({
        op: "create",
        row: { [title]: value, [rank]: i === 2 ? "skip" : `keep-${i}`, [notes]: "included" },
        beforeRowId: null,
      })),
    },
    newMutationContext()
  );
  return { bridge, tableId: table.id, title, rank, notes };
}

function titles(columnId: string): (string | null)[] {
  return [...document.querySelectorAll(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`)].map(
    (cell) => cell.textContent
  );
}

it("retains a hidden column's filter and sort when deleting a visible column", async () => {
  const { bridge, tableId, title, rank, notes } = await seed(["A", "B", "C"]);
  const filter: DatabaseTableView["filter"] = {
    logic: "and",
    conditions: [{ columnId: rank, op: "contains", value: "keep" }],
  };
  const sort: DatabaseTableView["sort"] = [{ columnId: rank, direction: "desc" }];
  const view: Partial<DatabaseTableView> = {
    hiddenColumns: [rank],
    columnOrder: [notes, rank, title],
    columnWidths: [130, 210],
    filter: { ...filter, conditions: [...filter.conditions, { columnId: notes, op: "is", value: "included" }] },
    sort: [{ columnId: notes, direction: "asc" }, ...sort],
  };
  const onViewChange = vi.fn();
  render(<DatabaseTable bridge={bridge} tableId={tableId} view={view} onViewChange={onViewChange} />);
  await waitFor(() => expect(titles(title)).toEqual(["B", "A"]));
  expect(headerIds()).toEqual([notes, title]);

  await openHeaderMenu(notes);
  fireEvent.click(document.querySelector("[data-destructive]")!);

  await waitFor(async () => {
    expect((await bridge.describeTable(tableId)).columns.map(({ id }) => id)).toEqual([title, rank]);
    expect(headerIds()).toEqual([title]);
  });
  expect.soft(onViewChange).toHaveBeenCalledWith({ filter, sort, columnOrder: [rank, title], columnWidths: [210] });
  expect(titles(title)).toEqual(["B", "A"]);
});

it("discards a text draft across a read-only round trip without remounting or resetting the view", async () => {
  const { bridge, tableId, title, rank, notes } = await seed(["Original"]);
  const before = await bridge.snapshotTable(tableId, {});
  const batchRows = vi.spyOn(bridge, "batchRows");
  const view = { hiddenColumns: [rank], columnOrder: [notes, title, rank], columnWidths: [170, 230] };
  const { rerender } = render(<DatabaseTable bridge={bridge} tableId={tableId} view={view} />);
  await waitFor(() => expect(titles(title)).toEqual(["Original"]));
  const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
  const tracks = table.style.gridTemplateColumns;
  const draft = () => document.querySelector<HTMLTextAreaElement>("[data-slot='docblocks/database-cell-multiline']");
  fireEvent.doubleClick(cellOf(title));
  expect(draft()?.value).toBe("Original");
  fireEvent.change(draft()!, { target: { value: "Unsaved" } });
  expect(draft()?.value).toBe("Unsaved");

  rerender(<DatabaseTable bridge={bridge} tableId={tableId} readOnly />);
  const readOnlyDraft = draft();
  expect.soft(readOnlyDraft === null).toBe(true);
  if (readOnlyDraft !== null) fireEvent.change(readOnlyDraft, { target: { value: "Typed while read-only" } });
  expect(batchRows).not.toHaveBeenCalled();

  rerender(<DatabaseTable bridge={bridge} tableId={tableId} />);
  const resumedDraft = draft();
  expect.soft(resumedDraft === null).toBe(true);
  if (resumedDraft !== null) await act(async () => fireEvent.blur(resumedDraft));
  expect.soft(batchRows).not.toHaveBeenCalled();
  expect.soft(await bridge.snapshotTable(tableId, {})).toEqual(before);
  expect(document.querySelector("[data-slot='docblocks/database-table']")).toBe(table);
  expect(table.style.gridTemplateColumns).toBe(tracks);
  expect(headerIds()).toEqual([notes, title]);

  fireEvent.doubleClick(cellOf(title));
  expect(draft()?.value).toBe("Original");
  fireEvent.change(draft()!, { target: { value: "Fresh edit" } });
  await act(async () => fireEvent.blur(draft()!));
  expect((await bridge.snapshotTable(tableId, {})).page.rows[0]?.cells[title]).toBe("Fresh edit");
});

it.each(["A", "Changed"])("appends paste overflow after unchanged rows when the first value is %s", async (first) => {
  const { bridge, tableId, title } = await seed(["A", "B"]);
  const before = (await bridge.snapshotTable(tableId, {})).page.rows;
  const batchRows = vi.spyOn(bridge, "batchRows");
  render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  await waitFor(() => expect(titles(title)).toEqual(["A", "B"]));
  const anchor = cellOf(title);
  fireEvent.pointerDown(anchor, { button: 0 });
  fireEvent.pointerUp(anchor);
  await act(async () => {
    fireEvent.paste(document.querySelector("[data-slot='docblocks/database-table']")!, {
      clipboardData: { getData: (mime: string) => (mime === "text/plain" ? `${first}\nB\nC\nD` : "") },
    });
  });

  const physical = (await bridge.snapshotTable(tableId, {})).page.rows;
  expect(physical.map((row) => row.cells[title])).toEqual([first, "B", "C", "D"]);
  expect(physical.slice(0, 2).map((row) => row.id)).toEqual(before.map((row) => row.id));
  expect(batchRows).toHaveBeenCalledTimes(1);
  expect(batchRows.mock.calls[0]?.[1].ops.filter((op) => op.op === "update").map((op) => op.rowId)).toEqual(
    first === "A" ? [] : [before[0]?.id]
  );
});
