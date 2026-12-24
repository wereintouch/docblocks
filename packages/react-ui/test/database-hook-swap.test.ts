// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

afterEach(cleanup);

async function seed(bridge: DatabaseBridge, name: string) {
  const table = await bridge.createTable({ name }, ctx());
  const column = await bridge.createColumn(
    table.result.id,
    { column: { name: "Value", type: "text", position: 0, nullable: true } },
    ctx()
  );
  return { tableId: table.result.id, columnId: column.result.id };
}

describe("database table identity swaps", () => {
  for (const swap of ["table", "bridge"] as const) {
    it(`preserves the first query on a ${swap} swap`, async () => {
      const firstBridge = createMemoryDatabaseBridge();
      const secondBridge = swap === "table" ? firstBridge : createMemoryDatabaseBridge();
      const first = await seed(firstBridge, "First");
      const second = await seed(secondBridge, "Second");
      const queries: Parameters<DatabaseBridge["snapshotTable"]>[1][] = [];
      const recording: DatabaseBridge = {
        ...secondBridge,
        snapshotTable(tableId, query) {
          if (tableId === second.tableId) queries.push(query);
          return secondBridge.snapshotTable(tableId, query);
        },
      };
      const initialBridge = swap === "table" ? recording : firstBridge;
      const filter: DatabaseFilterPayload = {
        logic: "and",
        conditions: [{ columnId: second.columnId, op: "is", value: "match" }],
      };
      const sort: DatabaseSortKey[] = [{ columnId: second.columnId, direction: "desc" }];
      const { result, rerender } = renderHook(
        ({ bridge, tableId, filter, sort }) => useDatabaseTable(bridge, tableId, filter, sort),
        {
          initialProps: {
            bridge: initialBridge,
            tableId: first.tableId,
            filter: undefined as DatabaseFilterPayload | undefined,
            sort: undefined as DatabaseSortKey[] | undefined,
          },
        }
      );
      await waitFor(() => expect(result.current.table?.name).toBe("First"));
      rerender({ bridge: recording, tableId: second.tableId, filter, sort });
      await waitFor(() => expect(result.current.table?.name).toBe("Second"));
      expect(queries[0]).toEqual({ filter, sort: [{ fieldId: second.columnId, direction: "desc" }] });
    });
  }
});
