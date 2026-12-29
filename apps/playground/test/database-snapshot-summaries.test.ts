import { expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { seedTable } from "./database-bridge-helpers";
import { exactBridge } from "./database-exact-helpers";

it.each([false, true])("aggregates the filtered snapshot before paging (exact: %s)", async (exact) => {
  const base = createMemoryDatabaseBridge();
  const { tableId, nameColumnId, ageColumnId } = await seedTable(base);
  const bridge = exact ? await exactBridge(base) : base;
  const result = await bridge.snapshotTable(tableId, {
    filter: { logic: "and", conditions: [{ columnId: nameColumnId, op: "is not", value: "Alice" }] },
    limit: 1,
    summaries: [
      { columnId: ageColumnId, op: "sum" },
      { columnId: nameColumnId, op: "unique" },
      { columnId: "removed", op: "min" },
    ],
  });
  expect(result.page.rows).toHaveLength(1);
  expect(result.page.nextCursor).not.toBeNull();
  expect(result.summaries).toEqual([
    { columnId: ageColumnId, op: "sum", value: exact ? "105" : 105 },
    { columnId: nameColumnId, op: "unique", value: 4 },
  ]);
  expect((await bridge.describeProtocol()).capabilities).toContain("columnSummariesV1");
});
