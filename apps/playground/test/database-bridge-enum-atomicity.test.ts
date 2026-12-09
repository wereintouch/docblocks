/** A rejected enum column creates no dictionary, and concurrent requests cannot interleave its catalog writes. */
import type { ColumnCreateInput, EnumOptionInput } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { MAX_BATCH_OPS, MAX_REQUEST_BYTES } from "../src/memory-bridge/constants";
import { codeOf, ctx } from "./database-bridge-helpers";

type Bridge = ReturnType<typeof createMemoryDatabaseBridge>;

async function seedTable(bridge: Bridge) {
  const table = await bridge.createTable({ name: "Tasks" }, ctx());
  return table.result.id;
}

const enumColumn = {
  name: "Status",
  type: "text" as const,
  position: 0,
  nullable: true,
  reference: { kind: "enum" as const, many: false },
};

async function seedAnchor(bridge: Bridge, tableId: string) {
  const receipt = await bridge.createColumn(
    tableId,
    { column: { name: "Anchor", type: "text", position: 0, nullable: true } },
    ctx()
  );
  return receipt.result.id;
}

describe("the enum catalog — concurrent mutations cannot strand the create", () => {
  it("an anchor deletion issued after the create's call stands the create whole, then the delete lands", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const anchorId = await seedAnchor(bridge, tableId);
    const [created] = await Promise.all([
      bridge.createColumn(
        tableId,
        { column: enumColumn, afterColumnId: anchorId, enumOptions: [{ name: "todo" }] },
        ctx("enum-race-after")
      ),
      bridge.deleteColumn(tableId, anchorId, ctx()),
    ]);
    // The create stood whole in the call's own turn (the catalog and the
    // outer column committed before the deletion could interleave); the
    // anchor deletion landed after.
    expect(created.result.reference?.tableId).toBeTruthy();
    const columns = (await bridge.describeTable(tableId)).columns;
    expect(columns.map((column) => column.name)).toEqual(["Status"]);
    expect(columns[0]!.id).toBe(created.result.id);
    const page = await bridge.snapshotTable(created.result.reference!.tableId!, {});
    expect(page.page.rows).toHaveLength(1);
  });

  it("an anchor deletion issued before the create's call rejects it with no stranded catalog", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const anchorId = await seedAnchor(bridge, tableId);
    const [deleted, created] = await Promise.allSettled([
      bridge.deleteColumn(tableId, anchorId, ctx()),
      bridge.createColumn(
        tableId,
        { column: enumColumn, afterColumnId: anchorId, enumOptions: [{ name: "todo" }] },
        ctx("enum-race-before")
      ),
    ]);
    expect(deleted.status).toBe("fulfilled");
    expect(created.status).toBe("rejected");
    const reason = created.status === "rejected" ? created.reason : undefined;
    expect(codeOf(reason)).toBe("invalid_column");
    // No catalog op committed under the outer id — the hidden dictionary
    // never stood over the vanished anchor.
    await expect(bridge.getOperationStatus("enum-race-before:enum-catalog:table")).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "operation_unknown"
    );
    // A corrected retry stands exactly one dictionary over one column.
    const receipt = await bridge.createColumn(
      tableId,
      { column: enumColumn, enumOptions: [{ name: "todo" }] },
      ctx("enum-race-before")
    );
    expect(receipt.result.reference?.tableId).toBeTruthy();
    expect((await bridge.listTables()).map((table) => table.id)).toEqual([tableId]);
    expect((await bridge.describeTable(tableId)).columns).toHaveLength(1);
  });

  it("input mutated after the call cannot alter the committed create", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const input: ColumnCreateInput = {
      column: { name: "Status", type: "text", position: 0, nullable: true, reference: { kind: "enum", many: false } },
      enumOptions: [{ name: "todo" }],
    };
    const pending = bridge.createColumn(tableId, input, ctx("enum-midflight"));
    // The mutation lands after the call returned its promise — the whole
    // create (the catalog + the outer column) already stood in the call's
    // synchronous turn, so the mutation cannot reach it.
    input.column.name = "Mutated";
    input.enumOptions!.push({ name: "late" });
    const receipt = await pending;
    expect(receipt.result.name).toBe("Status");
    expect(receipt.result.reference?.kind).toBe("enum");
    const page = await bridge.snapshotTable(receipt.result.reference!.tableId!, {});
    expect(page.page.rows).toHaveLength(1);
    expect(page.page.rows[0]!.cells[receipt.result.reference!.displayColumnId!]).toBe("todo");
  });

  it("an option batch over the op limit rejects before the dictionary stands (no orphan)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const opId = "enum-oversize-count";
    const options: EnumOptionInput[] = Array.from({ length: MAX_BATCH_OPS + 1 }, (_, index) => ({
      name: `option-${index}`,
    }));
    await expect(
      bridge.createColumn(tableId, { column: enumColumn, enumOptions: options }, ctx(opId))
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "limit_exceeded");
    // No catalog op committed under the outer id — the hidden dictionary
    // never stood (the derived id and the outer id all stand unknown).
    await expect(bridge.getOperationStatus(`${opId}:enum-catalog:table`)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "operation_unknown"
    );
    await expect(bridge.getOperationStatus(opId)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "operation_unknown"
    );
    await expect(bridge.describeTable("table-tasks-status-enum")).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "not_found"
    );
    // The same id retries clean over one fresh dictionary at the unsquatted id.
    const receipt = await bridge.createColumn(
      tableId,
      { column: enumColumn, enumOptions: [{ name: "todo" }] },
      ctx(opId)
    );
    expect(receipt.result.reference?.tableId).toBe("table-tasks-status-enum");
    expect((await bridge.describeTable(tableId)).columns).toHaveLength(1);
  });

  it("an oversized serialized option row rejects before the dictionary stands (no orphan)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const opId = "enum-oversize-bytes";
    await expect(
      bridge.createColumn(
        tableId,
        { column: enumColumn, enumOptions: [{ name: "x".repeat(MAX_REQUEST_BYTES) }] },
        ctx(opId)
      )
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "payload_too_large");
    await expect(bridge.getOperationStatus(`${opId}:enum-catalog:table`)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "operation_unknown"
    );
    await expect(bridge.getOperationStatus(opId)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "operation_unknown"
    );
    await expect(bridge.describeTable("table-tasks-status-enum")).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "not_found"
    );
    // The same id retries clean over one fresh dictionary at the unsquatted id.
    const receipt = await bridge.createColumn(
      tableId,
      { column: enumColumn, enumOptions: [{ name: "todo" }] },
      ctx(opId)
    );
    expect(receipt.result.reference?.tableId).toBe("table-tasks-status-enum");
  });

  it("invalid options reject before the first side effect (no catalog op stands)", async () => {
    const cases: { opId: string; options: unknown }[] = [
      { opId: "enum-bad-not-array", options: { name: "todo" } },
      { opId: "enum-bad-null-entry", options: [null] },
      { opId: "enum-bad-array-entry", options: [["todo"]] },
      { opId: "enum-bad-blank-name", options: [{ name: "   " }] },
      { opId: "enum-bad-name-type", options: [{ name: 42 }] },
      { opId: "enum-bad-color-type", options: [{ name: "todo", color: 7 }] },
    ];
    for (const { opId, options } of cases) {
      const bridge = createMemoryDatabaseBridge();
      const tableId = await seedTable(bridge);
      await expect(
        bridge.createColumn(tableId, { column: enumColumn, enumOptions: options as EnumOptionInput[] }, ctx(opId))
      ).rejects.toSatisfy((error: unknown) => codeOf(error) === "validation");
      // No catalog op committed under the outer id — the dictionary and
      // its columns never stood over the invalid options.
      await expect(bridge.getOperationStatus(`${opId}:enum-catalog:table`)).rejects.toSatisfy(
        (error: unknown) => codeOf(error) === "operation_unknown"
      );
    }
  });
});

describe("the enum catalog — derived operation ids stand collision-free", () => {
  async function seedTable(bridge: ReturnType<typeof createMemoryDatabaseBridge>) {
    const table = await bridge.createTable({ name: "Tasks" }, ctx());
    return table.result.id;
  }

  const enumColumn = {
    name: "Status",
    type: "text" as const,
    position: 0,
    nullable: true,
    reference: { kind: "enum" as const, many: false },
  };

  for (const suffix of ["table", "name", "color", "options"] as const) {
    it(`a committed operation squatting the derived id "${suffix}" stands the create whole and the squatter intact`, async () => {
      const bridge = createMemoryDatabaseBridge();
      const tableId = await seedTable(bridge);
      const outer = `enum-squat-${suffix}`;
      // An ordinary committed operation over the derived id the catalog
      // would naturally stand (a client's unrelated create / a table).
      const squatted =
        suffix === "table"
          ? await bridge.createTable({ name: "Inbox" }, ctx(`${outer}:enum-catalog:table`))
          : await bridge.createColumn(
              tableId,
              { column: { name: `Unrelated-${suffix}`, type: "text", position: 0, nullable: true } },
              ctx(`${outer}:enum-catalog:${suffix}`)
            );
      // The enum create over the outer id stands the whole catalog over
      // freshly allocated derived ids — no idempotency conflict, no
      // foreign receipt replayed as an inner op's stand.
      const created = await bridge.createColumn(
        tableId,
        { column: enumColumn, enumOptions: [{ name: "todo", color: "#f4e07d" }] },
        ctx(outer)
      );
      const reference = created.result.reference!;
      expect(reference.kind).toBe("enum");
      expect(reference.tableId).toBeTruthy();
      // The squatted operation's own receipt stands unchanged under its id.
      const squattedStatus = await bridge.getOperationStatus(`${outer}:enum-catalog:${suffix}`);
      expect(squattedStatus).toMatchObject({ state: "committed", receipt: { result: squatted.result } });
      // The dictionary stands over its own columns and the option row.
      const dictionary = await bridge.describeTable(reference.tableId!);
      const nameColumn = dictionary.columns.find((column) => column.id === reference.displayColumnId);
      expect(nameColumn?.name).toBe("name");
      const page = await bridge.snapshotTable(reference.tableId!, {});
      expect(page.page.rows.map((row) => row.cells[reference.displayColumnId!])).toEqual(["todo"]);
      expect(page.page.rows[0]!.cells[reference.colorColumnId!]).toBe("#f4e07d");
      // The outer table keeps the squatted column beside the enum column
      // (the table squatter stands over its own table, not the outer one;
      // the enum column's position 0 stands the insert at the head).
      expect((await bridge.describeTable(tableId)).columns.map((column) => column.name)).toEqual(
        suffix === "table" ? ["Status"] : ["Status", `Unrelated-${suffix}`]
      );
    });
  }
});
