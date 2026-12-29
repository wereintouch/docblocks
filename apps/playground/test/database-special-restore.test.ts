import type { Column } from "docblocks-react-ui";
import { afterEach, expect, it, vi } from "vitest";

import { STORAGE_KEY } from "../src/bridge-snapshot";
import type { SnapshotTable } from "../src/bridge-snapshot";
import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { createPersistentDatabaseBridge } from "../src/persistent-bridge";
import { ctx } from "./database-bridge-helpers";

const LEGACY_TABLE_ID = "table-legacy";
const LEGACY_ROW_ID = `r-${LEGACY_TABLE_ID}-1`;

function legacyColumn(position: number, type: string, extra?: Partial<Column>): Column {
  return {
    id: `c-${LEGACY_TABLE_ID}-${position + 1}`,
    name: `Field ${position + 1}`,
    type,
    position,
    nullable: true,
    revision: `rev-${position + 1}`,
    ...extra,
  };
}

function legacyTable(columns: Column[], values: unknown[]): SnapshotTable {
  return {
    id: LEGACY_TABLE_ID,
    name: "Archive",
    columns,
    rows: [
      {
        id: LEGACY_ROW_ID,
        orderKey: 3,
        revision: "rev-10",
        cells: Object.fromEntries(columns.map(({ id }, index) => [id, values[index]])),
      },
    ],
  };
}

function openLegacyStorage(table: SnapshotTable) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const storage = new Map([[STORAGE_KEY, JSON.stringify({ tables: [table] })]]);
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    setTimeout,
    clearTimeout,
  });
  return storage;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps incompatible legacy cells verbatim across a save and reload without downgrading compatible columns", async () => {
  const oldRating = legacyColumn(0, "rating", { operators: ["is", "contains"] });
  const oldUser = legacyColumn(1, "user");
  const currentRating = legacyColumn(2, "rating");
  const currentUser = legacyColumn(3, "user");
  const reference = { kind: "row", tableId: "table-missing", many: true } as const;
  const rowLink = legacyColumn(4, "rating", { reference });
  const saved = legacyTable(
    [oldRating, oldUser, currentRating, currentUser, rowLink],
    ["excellent", " \t ", 3, "person:1", ["r-table-missing-1"]]
  );
  const storage = openLegacyStorage(saved);
  const bridge = createPersistentDatabaseBridge();
  const expectedColumns = [
    { ...oldRating, type: "legacy:rating" },
    { ...oldUser, type: "legacy:user" },
    currentRating,
    currentUser,
    rowLink,
  ];

  const query = {
    filter: { logic: "and" as const, conditions: [{ columnId: oldRating.id, op: "contains", value: "cell" }] },
  };
  await expect(bridge.snapshotTable(saved.id, query)).resolves.toMatchObject({
    columns: expectedColumns,
    page: { rows: saved.rows },
  });
  await bridge.renameTable(saved.id, { name: "Renamed archive" }, ctx());
  await vi.runAllTimersAsync();
  expect(storage.has(`${STORAGE_KEY}-backup`)).toBe(false);
  const persisted: unknown = JSON.parse(storage.get(STORAGE_KEY)!);
  expect(persisted).toMatchObject({ tables: [{ schemaVersion: 1, columns: expectedColumns, rows: saved.rows }] });
  await expect(createPersistentDatabaseBridge().snapshotTable(saved.id, query)).resolves.toMatchObject({
    table: { name: "Renamed archive" },
    columns: expectedColumns,
    page: { rows: saved.rows },
  });
});

it("rejects malformed or inapplicable rating settings only when the table declares the current schema", async () => {
  const column = legacyColumn(0, "rating");
  const saved = legacyTable([column], [2]);
  const columns = [
    { ...column, rating: { style: "star", color: "#123456", max: 0 } },
    {
      ...column,
      reference: { kind: "row", tableId: "table-missing", many: false },
      rating: { style: "star", color: "#123456", max: 5 },
    },
  ];
  for (const invalid of columns) {
    const legacy = { ...saved, columns: [invalid] };
    const fresh = createMemoryDatabaseBridge({ snapshot: { tables: [legacy] } });
    const restored = await fresh.snapshotTable(saved.id, {});
    expect(restored.columns).toMatchObject([{ ...column, type: invalid.reference ? "rating" : "legacy:rating" }]);
    expect(restored.columns[0]).not.toHaveProperty("rating");
    expect(restored.page.rows).toMatchObject(saved.rows);

    const onRestoreError = vi.fn();
    const strict = createMemoryDatabaseBridge({
      snapshot: { tables: [{ ...legacy, schemaVersion: 1 }] },
      onRestoreError,
    });
    expect(onRestoreError).toHaveBeenCalledOnce();
    await expect(strict.listTables()).resolves.toEqual([]);
  }
});

it("does not reinterpret an unknown table schema version as legacy", async () => {
  const saved = legacyTable([legacyColumn(0, "rating")], [3]);
  const onRestoreError = vi.fn();
  const fresh = createMemoryDatabaseBridge({ snapshot: { tables: [{ ...saved, schemaVersion: 2 }] }, onRestoreError });
  expect(onRestoreError).toHaveBeenCalledOnce();
  await expect(fresh.listTables()).resolves.toEqual([]);
});
