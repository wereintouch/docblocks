/** The in-memory reference bridge's conformance — the enum catalog's atomic create. */
import { ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { codeOf, ctx } from "./database-bridge-helpers";

describe("the enum catalog — the consumer's create (the column create's enumOptions)", () => {
  async function seedTable(bridge: ReturnType<typeof createMemoryDatabaseBridge>) {
    const table = await bridge.createTable({ name: "Tasks" }, ctx());
    return table.result.id;
  }

  it("creates the hidden dictionary + its name/color columns + the option rows in one operation and returns the ids", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const receipt = await bridge.createColumn(
      tableId,
      {
        column: {
          name: "Status",
          type: "text",
          position: 0,
          nullable: true,
          reference: { kind: "enum", many: false },
        },
        enumOptions: [{ name: "todo", color: "#f4e07d" }, { name: "done" }],
      },
      ctx("enum-create")
    );
    const column = receipt.result;
    const reference = column.reference!;
    // The consumer assigned the ids: the dictionary + the declared
    // name/color columns.
    expect(reference.kind).toBe("enum");
    expect(reference.tableId).toBeTruthy();
    expect(reference.displayColumnId).toBeTruthy();
    expect(reference.colorColumnId).toBeTruthy();
    expect(reference.junctionTableId).toBeUndefined();
    // The dictionary is a hidden system table (the catalog's stand).
    expect((await bridge.listTables()).map((table) => table.id)).not.toContain(reference.tableId);
    const dictionary = await bridge.describeTable(reference.tableId);
    expect(dictionary.table.system).toBe(true);
    expect(dictionary.columns.map((entry) => entry.name)).toEqual([ENUM_OPTION_NAME_COLUMN, ENUM_OPTION_COLOR_COLUMN]);
    // The option rows stand the labels / the colors over the declared
    // columns' ids.
    const page = await bridge.snapshotTable(reference.tableId, {});
    expect(page.page.rows.map((row) => row.cells[reference.displayColumnId!])).toEqual(["todo", "done"]);
    expect(page.page.rows[0]!.cells[reference.colorColumnId!]).toBe("#f4e07d");
    expect(page.page.rows[1]!.cells[reference.colorColumnId!]).toBeUndefined();
  });

  it("replays the same operation id over one dictionary (the idempotent stand)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const input = {
      column: {
        name: "Status",
        type: "text",
        position: 0,
        nullable: true,
        reference: { kind: "enum" as const, many: false },
      },
      enumOptions: [{ name: "todo" }],
    };
    const first = await bridge.createColumn(tableId, input, ctx("enum-retry"));
    const second = await bridge.createColumn(tableId, input, ctx("enum-retry"));
    expect(second.result.id).toBe(first.result.id);
    expect(second.result.reference?.tableId).toBe(first.result.reference?.tableId);
    // One dictionary stands the retry (the inner ops replay their own
    // idempotency entries).
    const tables = await bridge.listTables();
    expect(tables).toHaveLength(1);
  });

  it("rejects a reference without the tableId (the enum create's enumOptions absent)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    await expect(
      bridge.createColumn(
        tableId,
        {
          column: {
            name: "Status",
            type: "text",
            position: 0,
            nullable: true,
            reference: { kind: "enum", many: false },
          },
        },
        ctx()
      )
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "validation");
  });

  it("rejects the declared catalog columns that do not stand in the dictionary", async () => {
    const bridge = createMemoryDatabaseBridge();
    const tableId = await seedTable(bridge);
    const dictionary = await bridge.createTable({ name: "Statuses", system: true }, ctx());
    await expect(
      bridge.createColumn(
        tableId,
        {
          column: {
            name: "Status",
            type: "text",
            position: 0,
            nullable: true,
            reference: {
              kind: "enum",
              tableId: dictionary.result.id,
              many: false,
              colorColumnId: "c-unknown-1",
            },
          },
        },
        ctx()
      )
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "invalid_column");
  });
});
