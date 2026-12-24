// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import type { DatabaseBlock } from "docblocks-core";

import { BridgeError } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { newMutationContext } from "../src/database/use-database-table";
import { deferred } from "./database-stream-recovery.helpers";
import { cellOf, openHeaderMenu, renderGrid, stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

it("preserves a newer filter while rolling back unchanged fields after a failed delete", async () => {
  const bridge = createMemoryDatabaseBridge();
  const first = (await bridge.createTable({ name: "First" }, newMutationContext())).result;
  const second = (await bridge.createTable({ name: "Second" }, newMutationContext())).result;
  const column = (
    await bridge.createColumn(
      first.id,
      { column: { name: "Value", type: "text", position: 0, nullable: true } },
      newMutationContext()
    )
  ).result;
  const other = (
    await bridge.createColumn(
      second.id,
      { column: { name: "Other", type: "text", position: 0, nullable: true } },
      newMutationContext()
    )
  ).result;
  await bridge.batchRows(
    first.id,
    { ops: [{ op: "create", row: { [column.id]: "one" }, beforeRowId: null }] },
    newMutationContext()
  );
  await bridge.batchRows(
    second.id,
    { ops: [{ op: "create", row: { [other.id]: "two" }, beforeRowId: null }] },
    newMutationContext()
  );
  const before = await Promise.all([bridge.snapshotTable(first.id, {}), bridge.snapshotTable(second.id, {})]);
  const { gate, release } = deferred();
  vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  const { doc, blockId } = renderGrid(bridge, first.id, { columnOrder: [column.id] });
  const original = { logic: "and" as const, conditions: [{ columnId: column.id, op: "is" as const, value: "one" }] };
  await act(async () => doc.updateBlock(blockId, { filter: original, columnWidths: [220] }));
  await waitFor(() => expect(cellOf(column.id)?.textContent).toBe("one"));
  await openHeaderMenu(column.id);
  fireEvent.click(document.querySelector("[data-destructive]")!);
  await waitFor(() => expect((doc.getBlock(blockId) as DatabaseBlock).attrs.filter?.conditions).toEqual([]));
  const newer = { logic: "or" as const, conditions: [{ columnId: column.id, op: "is" as const, value: "new" }] };
  await act(async () => doc.updateBlock(blockId, { filter: newer }));
  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() => expect((doc.getBlock(blockId) as DatabaseBlock).attrs.columnOrder).toEqual([column.id]));
  const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
  expect(attrs.filter).toEqual(newer);
  expect(attrs.columnWidths).toEqual([220]);
  expect(await Promise.all([bridge.snapshotTable(first.id, {}), bridge.snapshotTable(second.id, {})])).toEqual(before);
});

it("switches standalone sessions without applying an old failed delete to either table", async () => {
  const bridge = createMemoryDatabaseBridge();
  const first = (await bridge.createTable({ name: "First" }, newMutationContext())).result;
  const second = (await bridge.createTable({ name: "Second" }, newMutationContext())).result;
  const column = (
    await bridge.createColumn(
      first.id,
      { column: { name: "Value", type: "text", position: 0, nullable: true } },
      newMutationContext()
    )
  ).result;
  const other = (
    await bridge.createColumn(
      second.id,
      { column: { name: "Other", type: "text", position: 0, nullable: true } },
      newMutationContext()
    )
  ).result;
  await bridge.batchRows(
    first.id,
    { ops: [{ op: "create", row: { [column.id]: "one" }, beforeRowId: null }] },
    newMutationContext()
  );
  await bridge.batchRows(
    second.id,
    { ops: [{ op: "create", row: { [other.id]: "two" }, beforeRowId: null }] },
    newMutationContext()
  );
  const before = await Promise.all([bridge.snapshotTable(first.id, {}), bridge.snapshotTable(second.id, {})]);
  const { gate, release } = deferred();
  const remove = vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  const changed = vi.fn();
  const view = { columnOrder: [column.id], columnWidths: [220] };
  const rendered = render(<DatabaseTable bridge={bridge} tableId={first.id} view={view} onViewChange={changed} />);
  await waitFor(() => expect(cellOf(column.id)?.textContent).toBe("one"));
  await openHeaderMenu(column.id);
  fireEvent.click(document.querySelector("[data-destructive]")!);
  await waitFor(() => expect(remove).toHaveBeenCalled());
  const nextView = { columnOrder: [other.id], columnWidths: [150] };
  rendered.rerender(<DatabaseTable bridge={bridge} tableId={second.id} view={nextView} onViewChange={changed} />);
  await waitFor(() => expect(cellOf(other.id)?.textContent).toBe("two"));
  expect(document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")?.style.gridTemplateColumns).toBe(
    "150px 2.5rem"
  );
  changed.mockClear();
  await act(async () => {
    release();
    await gate;
  });
  expect(changed).not.toHaveBeenCalled();
  expect(cellOf(other.id)?.textContent).toBe("two");
  expect(await Promise.all([bridge.snapshotTable(first.id, {}), bridge.snapshotTable(second.id, {})])).toEqual(before);
});
