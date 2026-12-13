import type { Column, DatabaseBridge } from "docblocks-react-ui";

import { createSeedHelpers } from "./database-seed-helpers";

function withLargeDemoPages<T extends DatabaseBridge>(bridge: T): T {
  return {
    ...bridge,
    snapshotTable: (tableId, query) =>
      bridge.snapshotTable(
        tableId,
        tableId === "table-demo" && query.limit === undefined ? { ...query, limit: 300 } : query
      ),
  };
}

async function seedLargeDemo(
  bridge: DatabaseBridge,
  tableId: string,
  columns: { title: string; count: string; done: string; status: string },
  options: Record<string, string>
): Promise<void> {
  const { ensureColumn, ensureRows } = createSeedHelpers(bridge);
  const extras: Column[] = [];
  for (let index = 1; index <= 16; index++) {
    extras.push(await ensureColumn(tableId, { name: `Detail ${index}`, type: "text" }));
  }
  const lanes = ["todo", "done", "doing"];
  const rows = Array.from({ length: 297 }, (_, index) => {
    const number = index + 4;
    const title = `Task ${String(number).padStart(3, "0")}`;
    const lane = lanes[index % lanes.length]!;
    return {
      key: title,
      cells: {
        [columns.title]: title,
        [columns.count]: String(number),
        [columns.done]: lane === "done",
        [columns.status]: options[lane] ?? null,
        ...Object.fromEntries(extras.map((column, i) => [column.id, `Row ${number} detail ${i + 1}`])),
      },
    };
  });
  await ensureRows(tableId, columns.title, rows);
}

export { seedLargeDemo, withLargeDemoPages };
