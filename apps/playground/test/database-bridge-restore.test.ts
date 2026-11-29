import { describe, expect, it } from "vitest";

import { seed, snapshotOf } from "../src/bridge-restore";
import { createMemoryDatabaseBridge } from "../src/memory-bridge";

/**
 * The harness's persistence round-trip (bridge-restore): the snapshot's
 * seed over a fresh bridge restores the column's system role and the row's
 * system instants — the bridge's create stamps the instants at the replay's
 * time, so the harness's persistence stand writes the saved ones back.
 */

function ctx() {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

describe("the harness's restore — the system columns' fidelity", () => {
  it("restores the column's system role and the row's saved system instants", async () => {
    const source = createMemoryDatabaseBridge();
    const table = await source.createTable({ name: "Audit" }, ctx());
    const tableId = table.result.id;
    const name = await source.createColumn(
      tableId,
      { column: { name: "Name", type: "text", position: 0, nullable: true } },
      ctx()
    );
    const idColumn = await source.createColumn(
      tableId,
      { column: { name: "ID", type: "uuid", position: 1, nullable: false, system: "id" } },
      ctx()
    );
    const created = await source.createColumn(
      tableId,
      { column: { name: "Created", type: "timestamptz", position: 2, nullable: false, system: "created" } },
      ctx()
    );
    const updated = await source.createColumn(
      tableId,
      { column: { name: "Updated", type: "timestamptz", position: 3, nullable: false, system: "updated" } },
      ctx()
    );
    await source.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [name.result.id]: "one" }, beforeRowId: null }] },
      ctx()
    );
    const before = await source.snapshotTable(tableId, {});
    const beforeRow = before.page.rows[0]!;
    expect(beforeRow.createdAt).toBeDefined();
    expect(beforeRow.updatedAt).toBeDefined();

    const snapshot = await snapshotOf(source);
    const restored = createMemoryDatabaseBridge();
    await seed(restored, snapshot);

    // The schema stands the roles (and the non-nullable stand they carry).
    const schema = await restored.describeTable(tableId);
    const byName = (columnName: string) => schema.columns.find((column) => column.name === columnName);
    expect(byName("ID")).toMatchObject({ id: idColumn.result.id, system: "id", nullable: false });
    expect(byName("Created")).toMatchObject({ id: created.result.id, system: "created", nullable: false });
    expect(byName("Updated")).toMatchObject({ id: updated.result.id, system: "updated", nullable: false });
    expect(byName("Name")?.system).toBeUndefined();

    // The rows stand the saved instants (never the replay's clock) and the
    // saved cells.
    const after = await restored.snapshotTable(tableId, {});
    const afterRow = after.page.rows[0]!;
    expect(afterRow.id).toBe(beforeRow.id);
    expect(afterRow.createdAt).toBe(beforeRow.createdAt);
    expect(afterRow.updatedAt).toBe(beforeRow.updatedAt);
    expect(afterRow.cells).toEqual(beforeRow.cells);
  });

  it("stands the not_found over an unknown row's instants' write-back", async () => {
    const bridge = createMemoryDatabaseBridge();
    const table = await bridge.createTable({ name: "Audit" }, ctx());
    let thrown: unknown;
    try {
      bridge.setRowInstants(table.result.id, "r-unknown-1", { createdAt: "2026-10-05T12:30:00.000Z" });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: "not_found" });
  });
});
