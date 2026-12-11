// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { DatabaseBlock, DatabaseFilterPayload } from "docblocks-core";

import { BridgeError } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { deferred } from "./database-stream-recovery.helpers";
import {
  cellOf,
  openAddColumnMenu,
  openHeaderMenu,
  renderGrid,
  stubPointerApi,
} from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

async function seed(bridge: ReturnType<typeof createMemoryDatabaseBridge>, label: string) {
  const { result: table } = await bridge.createTable({ name: label }, newMutationContext());
  const { result: column } = await bridge.createColumn(
    table.id,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    newMutationContext()
  );
  await bridge.batchRows(
    table.id,
    { ops: [{ op: "create", row: { [column.id]: label }, beforeRowId: null }] },
    newMutationContext()
  );
  const filter: DatabaseFilterPayload = { logic: "and", conditions: [{ columnId: column.id, op: "is", value: label }] };
  return { tableId: table.id, columnId: column.id, filter };
}

function undoButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-undo']")!;
}

describe("column writes that settle after a block relink", () => {
  it.each(["system create", "failed delete"] as const)("keeps a late %s out of the new view", async (operation) => {
    const bridge = createMemoryDatabaseBridge();
    const first = await seed(bridge, "Original row");
    const second = await seed(bridge, "Relinked row");
    const readRows = async (tableId: string) => (await bridge.snapshotTable(tableId, {})).page.rows;
    const firstRows = await readRows(first.tableId);
    const secondRows = await readRows(second.tableId);
    const { gate, release } = deferred();
    const { gate: finished, release: finish } = deferred();
    const createColumn = bridge.createColumn.bind(bridge);
    const add = vi.spyOn(bridge, "createColumn").mockImplementation(async (...args) => {
      await gate;
      try {
        return await createColumn(...args);
      } finally {
        finish();
      }
    });
    const remove = vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
      await gate;
      finish();
      throw new BridgeError("validation", "The original column cannot be deleted.");
    });

    const { doc, blockId } = renderGrid(bridge, first.tableId, { columnOrder: [first.columnId] });
    const attrs = () => (doc.getBlock(blockId) as DatabaseBlock).attrs;
    await act(async () => doc.updateBlock(blockId, { filter: first.filter }));
    await waitFor(() => expect(cellOf(first.columnId)?.textContent).toBe("Original row"));
    expect(undoButton().disabled).toBe(true);

    if (operation === "system create") {
      await openAddColumnMenu();
      fireEvent.click(document.querySelector("[data-system-role='id']")!);
      await waitFor(() => expect(add).toHaveBeenCalledWith(first.tableId, expect.anything(), expect.anything()));
    } else {
      await openHeaderMenu(first.columnId);
      fireEvent.click(document.querySelector("[data-destructive]")!);
      await waitFor(() => expect(remove).toHaveBeenCalledWith(first.tableId, first.columnId, expect.anything()));
      expect(attrs().filter?.conditions).toEqual([]);
    }

    const beforeRelink = attrs();
    await act(async () => {
      doc.updateBlock(blockId, { tableId: second.tableId, columnOrder: [second.columnId], filter: second.filter });
    });
    await waitFor(() => expect(cellOf(second.columnId)?.textContent).toBe("Relinked row"));
    const relinked = attrs();
    expect(relinked.filter).toEqual(second.filter);
    expect(relinked.columnOrder).toEqual([second.columnId]);
    const changes = vi.fn();
    const unsubscribe = doc.onChange(changes);
    try {
      await act(async () => {
        release();
        await finished;
      });
      const schema = await bridge.describeTable(first.tableId);
      expect(schema.columns.some((column) => column.system === "id")).toBe(operation === "system create");
      expect(await readRows(first.tableId)).toEqual(firstRows);
      expect(await readRows(second.tableId)).toEqual(secondRows);
      expect(undoButton().disabled).toBe(true);
      expect.soft(changes).not.toHaveBeenCalled();
      expect(attrs()).toEqual(relinked);
      await act(async () => doc.undo());
      expect(attrs()).toEqual(beforeRelink);
    } finally {
      unsubscribe();
    }
  });
});
