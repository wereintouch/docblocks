// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import type { DatabaseBridge } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { newMutationContext } from "../src/database/use-database-table";
import { stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

it("declines an overflow paste before optimistic edits when the bridge lacks mixedBatch", async () => {
  const base = createMemoryDatabaseBridge();
  const { result: table } = await base.createTable({ name: "Tasks" }, newMutationContext());
  const { result: column } = await base.createColumn(
    table.id,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    newMutationContext()
  );
  await base.batchRows(
    table.id,
    { ops: [{ op: "create", row: { [column.id]: "Original" }, beforeRowId: null }] },
    newMutationContext()
  );
  const before = await base.snapshotTable(table.id, {});
  const protocol = await base.describeProtocol();
  // Hold any unexpected call so a rollback cannot hide an optimistic edit.
  const batchRows = vi.fn<DatabaseBridge["batchRows"]>(() => new Promise<never>(() => undefined));
  const bridge: DatabaseBridge = {
    ...base,
    describeProtocol: async () => ({
      ...protocol,
      capabilities: protocol.capabilities.filter((capability) => capability !== "mixedBatch"),
    }),
    batchRows,
  };
  const grid = render(<DatabaseTable bridge={bridge} tableId={table.id} />);
  const cells = () => [...grid.container.querySelectorAll("[data-slot='docblocks/database-cell']")];
  const values = () => cells().map((cell) => cell.textContent);
  await waitFor(() => expect(values()).toEqual(["Original"]));
  expect(grid.queryByRole("alert")).toBeNull();
  const lastCell = cells()[0]!;
  fireEvent.pointerDown(lastCell, { button: 0 });
  fireEvent.pointerUp(lastCell);
  await act(async () => {
    fireEvent.paste(grid.container.querySelector("[data-slot='docblocks/database-table']")!, {
      clipboardData: { getData: (mime: string) => (mime === "text/plain" ? "Changed\nOverflow" : "") },
    });
  });
  expect.soft(batchRows).not.toHaveBeenCalled();
  expect.soft(values()).toEqual(["Original"]);
  const alert = grid.queryByRole("alert");
  expect.soft(alert?.getAttribute("data-code")).toBe("validation");
  expect
    .soft(alert?.textContent)
    .toContain("This table cannot update existing rows and add new rows in the same paste.");
  expect(grid.container.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-undo']")?.disabled).toBe(true);
  expect(grid.container.querySelector("[data-slot='docblocks/database-paste-range']")).toBeNull();
  const after = await base.snapshotTable(table.id, {});
  expect(after.page.rows).toEqual(before.page.rows);
  expect(after.page.asOfSeq).toBe(before.page.asOfSeq);
});
