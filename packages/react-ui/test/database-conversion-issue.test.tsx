// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useLayoutEffect, useRef, useState } from "react";

import { useConversionIssue } from "../src/database/grid/conversion/use-conversion-issue";
import type { UseDatabaseTable } from "../src/database/use-database-table";
import { deferred } from "./database-stream-recovery.helpers";

const ROW = 'row "a"]';
const COLUMN = "column 'a']";
const OTHER_COLUMN = "other-col";
const ROWS = [{ rowId: ROW, cells: {} }];
const TABLE = {
  name: "Inventory",
  columns: [
    { id: COLUMN, name: "Code", type: "text" },
    { id: OTHER_COLUMN, name: "Label", type: "text" },
  ],
} satisfies NonNullable<UseDatabaseTable["table"]>;

function tableData(patch: Partial<UseDatabaseTable> = {}): UseDatabaseTable {
  const unused = vi.fn<() => Promise<never>>();
  return {
    phase: "ready",
    table: TABLE,
    rows: [],
    pendingRow: null,
    dismissPendingRow: vi.fn(),
    revisionOf: vi.fn(),
    nextCursor: null,
    error: null,
    errorCode: null,
    capabilities: [],
    schemaRevision: "rev-1",
    formulas: null,
    insertRow: unused,
    updateRow: unused,
    updateRows: unused,
    pasteRows: unused,
    removeRow: unused,
    removeRows: unused,
    moveRow: unused,
    addColumn: unused,
    updateColumn: unused,
    deleteColumn: unused,
    renameColumn: unused,
    renameTable: unused,
    loadMore: vi.fn().mockResolvedValue(undefined),
    retry: vi.fn(),
    undo: unused,
    redo: unused,
    canUndo: false,
    canRedo: false,
    ...patch,
  };
}

type SelectCell = (rowId: string, columnId: string) => void;
interface GridHarnessProps {
  data: UseDatabaseTable;
  selectCell: SelectCell;
  hidden?: boolean;
  gridKey?: string;
}

function GridHarness({ data, selectCell, hidden, gridKey }: GridHarnessProps) {
  const tableRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState(false);
  const { goTo, unavailable } = useConversionIssue({ data, tableRef, selectCell });
  const columns = hidden ? [OTHER_COLUMN] : [COLUMN, OTHER_COLUMN];
  useLayoutEffect(() => {
    if (!dialog) return;
    const trigger = triggerRef.current;
    return () => trigger?.focus();
  }, [dialog]);
  function jump() {
    setDialog(false);
    goTo(ROW, COLUMN);
  }
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setDialog(true)}>
        Open issues
      </button>
      {dialog && (
        <div role="dialog">
          <button type="button" onClick={jump}>
            Go to issue
          </button>
        </div>
      )}
      <div key={gridKey} ref={tableRef} tabIndex={0} data-slot="docblocks/database-table" data-testid="grid">
        {columns.map((id) => (
          <div key={id} data-slot="docblocks/database-header-cell" data-column-id={id} />
        ))}
        {data.rows.flatMap(({ rowId }) =>
          columns.map((id) => (
            <div key={`${rowId}-${id}`} data-slot="docblocks/database-cell" data-row-id={rowId} data-column-id={id}>
              {rowId}:{id}
            </div>
          ))
        )}
      </div>
      <div data-slot="docblocks/database-cell" data-row-id={ROW} data-column-id={COLUMN} />
      {unavailable && <p role="status">Issue unavailable</p>}
    </>
  );
}

function setup(data: UseDatabaseTable, options: Partial<GridHarnessProps> = {}) {
  const selectCell = vi.fn<SelectCell>(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("grid"));
  });
  const view = render(<GridHarness data={data} selectCell={selectCell} {...options} />, { reactStrictMode: true });
  return {
    ...view,
    selectCell,
    update(next: UseDatabaseTable, props: Partial<GridHarnessProps> = options) {
      view.rerender(<GridHarness data={next} selectCell={selectCell} {...props} />);
    },
  };
}

function clickIssue() {
  fireEvent.click(screen.getByRole("button", { name: "Open issues" }));
  fireEvent.click(screen.getByRole("button", { name: "Go to issue" }));
}

afterEach(cleanup);

it("selects and scrolls the exact cell in its grid after closing the dialog, once per click", async () => {
  const data = tableData({ rows: ROWS, nextCursor: "a" });
  const { selectCell, update } = setup(data);
  const cell = screen.getByText(`${ROW}:${COLUMN}`);
  const scroll = vi.fn();
  Object.defineProperty(cell, "scrollIntoView", { value: scroll });
  expect(selectCell).not.toHaveBeenCalled();
  expect(data.loadMore).not.toHaveBeenCalled();
  clickIssue();
  await waitFor(() => expect(selectCell).toHaveBeenCalledExactlyOnceWith(ROW, COLUMN));
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest", inline: "nearest" });
  expect(data.loadMore).not.toHaveBeenCalled();
  update({ ...data });
  expect(selectCell).toHaveBeenCalledTimes(1);
});

it("uses serial ordinary pages until the issue row is rendered", async () => {
  const first = deferred();
  const second = deferred();
  const loadMore = vi.fn().mockReturnValueOnce(first.gate).mockReturnValueOnce(second.gate);
  const data = tableData({ loadMore, nextCursor: "a" });
  const { selectCell, update } = setup(data);
  clickIssue();
  await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
  update({ ...data, nextCursor: "b" });
  expect(loadMore).toHaveBeenCalledTimes(1);
  await act(async () => first.release());
  await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(2));
  await act(async () => {
    update({ ...data, rows: ROWS, nextCursor: "c" });
    second.release();
  });
  await waitFor(() => expect(selectCell).toHaveBeenCalledExactlyOnceWith(ROW, COLUMN));
  expect(loadMore.mock.calls).toEqual([[], []]);
  expect(screen.queryByRole("status")).toBeNull();
});

it.each([
  { name: "the filtered page is exhausted", data: {}, hidden: false },
  { name: "the issue column is hidden", data: { nextCursor: "a" }, hidden: true },
  { name: "the grid is loading", data: { phase: "loading", nextCursor: "a" }, hidden: false },
  { name: "the grid is broken", data: { phase: "broken", nextCursor: "a" }, hidden: false },
  { name: "a paging error is shown", data: { error: "Offline", nextCursor: "a" }, hidden: false },
] as const)("reports unavailable without paging when $name", async ({ data: patch, hidden }) => {
  const data = tableData(patch);
  const { selectCell } = setup(data, { hidden });
  clickIssue();
  await screen.findByText("Issue unavailable");
  expect(data.loadMore).not.toHaveBeenCalled();
  expect(selectCell).not.toHaveBeenCalled();
});

it.each(["a", "b"])("does not request a previously attempted cursor again (%s)", async (cursor) => {
  const first = deferred();
  const second = deferred();
  const loadMore = vi.fn().mockReturnValueOnce(first.gate).mockReturnValueOnce(second.gate);
  const data = tableData({ loadMore, nextCursor: "a" });
  const { selectCell, update } = setup(data);
  clickIssue();
  await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
  await act(async () => {
    update({ ...data, nextCursor: cursor });
    first.release();
  });
  if (cursor === "b") {
    await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(2));
    await act(async () => {
      update({ ...data, nextCursor: "a" });
      second.release();
    });
  }
  await screen.findByText("Issue unavailable");
  expect(loadMore).toHaveBeenCalledTimes(cursor === "a" ? 1 : 2);
  expect(selectCell).not.toHaveBeenCalled();

  update({ ...data, rows: ROWS });
  clickIssue();
  await waitFor(() => expect(selectCell).toHaveBeenCalledExactlyOnceWith(ROW, COLUMN));
  expect(screen.queryByRole("status")).toBeNull();
});

it("reports a failed page and stops even if another cursor is available", async () => {
  const page = deferred();
  const loadMore = vi.fn(async () => {
    await page.gate;
    throw new Error("Offline");
  });
  const data = tableData({ loadMore, nextCursor: "a" });
  const { selectCell, update } = setup(data);
  clickIssue();
  await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
  update({ ...data, nextCursor: "b" });
  await act(async () => page.release());
  await screen.findByText("Issue unavailable");
  expect(loadMore).toHaveBeenCalledTimes(1);
  expect(selectCell).not.toHaveBeenCalled();
});

it.each(["replaced", "unmounted", "loading"] as const)("drops a pending jump when its grid is %s", async (kind) => {
  const page = deferred();
  const data = tableData({ nextCursor: "a", loadMore: vi.fn().mockReturnValue(page.gate) });
  const { selectCell, update, unmount } = setup(data);
  clickIssue();
  await waitFor(() => expect(data.loadMore).toHaveBeenCalledTimes(1));
  if (kind === "unmounted") unmount();
  else if (kind === "loading") {
    update({ ...data, phase: "loading", nextCursor: null });
    await screen.findByText("Issue unavailable");
    update({ ...data, rows: ROWS, nextCursor: "b" });
  } else update({ ...data, rows: ROWS, nextCursor: "b" }, { gridKey: "replacement" });
  await act(async () => page.release());
  expect(data.loadMore).toHaveBeenCalledTimes(1);
  expect(selectCell).not.toHaveBeenCalled();
});
