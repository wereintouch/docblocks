// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardCardFace } from "../src/database/board/BoardCardFace";
import { BridgeError, type SubscriptionObserver } from "../src/database/bridge";
import { LinkedRowProvider } from "../src/database/grid/linked-row-context";
import { useGridRefTables } from "../src/database/grid/use-grid-ref-tables";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { columnToGrid } from "../src/database/use-database-table";
import { ctx, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

async function setup(many: boolean, denied = false, projected = false, board = false) {
  const memory = createMemoryDatabaseBridge();
  const projection = projected ? ({ revision: "DBX/1", scalarProfile: "exact-v1" } as const) : undefined;
  const bridge = projection ? await withFormulaProjection(memory, true).openProjection!(projection) : memory;
  const target = await seed(memory);
  const {
    result: { id: tableId },
  } = await bridge.createTable({ name: "Tasks" }, ctx());
  const { result: link } = await bridge.createColumn(
    tableId,
    {
      column: {
        name: "Person",
        position: 0,
        type: "text",
        nullable: true,
        reference: { kind: "row", many, tableId: target.tableId },
      },
    },
    ctx()
  );
  await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [link.id]: many ? target.rowIds : target.rowIds[0] }, beforeRowId: null }] },
    ctx()
  );
  const snapshot = bridge.snapshotTable;
  if (denied)
    bridge.snapshotTable = async (id, query) => {
      if (id === target.tableId) throw new BridgeError("forbidden", "Denied");
      return snapshot(id, query);
    };
  let observer: SubscriptionObserver | undefined;
  const subscribe = bridge.subscribeTable;
  bridge.subscribeTable = (id, args, current) => {
    if (id === target.tableId) observer = current;
    return subscribe(id, args, current);
  };
  const writes = vi.spyOn(bridge, "batchRows");
  if (board) {
    const { columns, page } = await bridge.snapshotTable(tableId, {});
    const fields = columns.map((column) => columnToGrid(column));
    const preferences = {
      groupColumnId: null,
      titleColumnId: null,
      fieldIds: [link.id],
      laneOrder: [],
      hiddenLanes: [],
    };
    function Card() {
      const { refTableData: refs } = useGridRefTables(bridge, fields, projection);
      return (
        <LinkedRowProvider bridge={bridge} expected={projection} refs={refs}>
          <BoardCardFace row={page.rows[0]!} columns={fields} preferences={preferences} refs={refs} />
        </LinkedRowProvider>
      );
    }
    render(<Card />);
  } else render(<DatabaseTable bridge={bridge} projection={projection} tableId={tableId} />);
  const revoke = () => observer!.reset({ code: "permission_lost" });
  return { writes, target, revoke };
}

it.each([false, true])(
  "inspects the selected linked row from the grid and above an open card (many: %s)",
  async (many) => {
    const { writes } = await setup(many);
    const name = many ? "Bob" : "Alice";
    const chip = await screen.findByRole("button", { name });
    fireEvent.click(chip);
    const details = screen.getByRole("dialog");
    expect(within(details).getByText(name)).toBeTruthy();
    fireEvent.click(within(details).getByRole("button", { name: "Close" }));
    fireEvent.click(document.querySelector('[data-slot="docblocks/database-row-expand"]')!);
    const parent = screen.getByRole("dialog");
    fireEvent.click(within(parent).getByRole("button", { name }));
    const child = screen.getAllByRole("dialog")[1]!;
    expect(within(child).getByText(name)).toBeTruthy();
    fireEvent.click(within(child).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog")).toBe(parent);
    expect(writes).not.toHaveBeenCalled();
  }
);

it.each([false, true])(
  "removes a revoked target card and label but keeps the parent open (projected: %s)",
  async (projected) => {
    const { revoke, target } = await setup(false, false, projected);
    await screen.findByRole("button", { name: "Alice" });
    fireEvent.click(document.querySelector('[data-slot="docblocks/database-row-expand"]')!);
    const parent = screen.getByRole("dialog");
    fireEvent.click(within(parent).getByRole("button", { name: "Alice" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(2);
    act(revoke);
    expect(screen.getByRole("dialog")).toBe(parent);
    expect(screen.queryByText("Alice")).toBeNull();
    expect(within(parent).getByText(target.rowIds[0]!)).toBeTruthy();
    expect(screen.queryByRole("button", { name: target.rowIds[0] })).toBeNull();
  }
);

it.each([false, true])("replaces a revoked board link with its stored ID (projected: %s)", async (projected) => {
  const { revoke, target } = await setup(false, false, projected, true);
  fireEvent.click(await screen.findByRole("button", { name: "Alice" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  act(revoke);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Alice")).toBeNull();
  expect(screen.getByText(target.rowIds[0]!)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it.each([false, true])(
  "retains only the raw ID when the linked table denies reads (projected: %s)",
  async (projected) => {
    const { target } = await setup(false, true, projected);
    await waitFor(() => expect(screen.getByText(target.rowIds[0]!)).toBeTruthy());
    expect(screen.queryByRole("button", { name: target.rowIds[0] })).toBeNull();
    expect(screen.queryByText("Alice")).toBeNull();
  }
);
