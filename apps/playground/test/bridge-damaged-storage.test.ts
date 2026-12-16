import { afterEach, describe, expect, it, vi } from "vitest";

import { STORAGE_KEY } from "../src/bridge-snapshot";
import type { SnapshotTable } from "../src/bridge-snapshot";
import { createPersistentDatabaseBridge, newMutationContext } from "../src/persistent-bridge";

const BACKUP_KEY = `${STORAGE_KEY}-backup`;

function savedTable(id: string): SnapshotTable {
  const columnId = `c-${id}-1`;
  return {
    id,
    name: id,
    columns: [{ id: columnId, name: "Label", type: "text", position: 0, nullable: true, revision: "rev-3" }],
    rows: [{ id: `r-${id}-1`, orderKey: 1, revision: "rev-5", cells: { [columnId]: "Retained" } }],
  };
}

function openSavedBridge(raw: string, initialBackup?: string) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const bridge = createPersistentDatabaseBridge();
  const storage = new Map([[STORAGE_KEY, raw]]);
  if (initialBackup !== undefined) storage.set(BACKUP_KEY, initialBackup);
  const localStorage = {
    getItem: vi.fn((key: string) => storage.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      storage.set(key, value);
    }),
  };
  vi.stubGlobal("window", { localStorage, setTimeout, clearTimeout });

  async function addTable(name = "New table") {
    const { result } = await bridge.createTable({ name }, newMutationContext());
    await vi.runAllTimersAsync();
    return result.id;
  }

  return { bridge, addTable, localStorage, storage };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("playground storage recovery", () => {
  const broken = savedTable("table-broken");
  const column = broken.columns[0]!;
  const row = broken.rows[0]!;
  const reference = { kind: "row", tableId: "table-missing", many: false };

  it.each([
    ["null table", null],
    ["column container", { ...broken, columns: {} }],
    ["row container", { ...broken, rows: {} }],
    ["null column", { ...broken, columns: [null] }],
    ["null row", { ...broken, rows: [null] }],
    ["column position", { ...broken, columns: [{ ...column, position: 1.5 }] }],
    ["column nullability", { ...broken, columns: [{ ...column, nullable: null }] }],
    ["null reference", { ...broken, columns: [{ ...column, reference: null }] }],
    ["reference field", { ...broken, columns: [{ ...column, reference: { ...reference, displayColumnId: [] } }] }],
    ["operators container", { ...broken, columns: [{ ...column, operators: "eq" }] }],
    ["number display field", { ...broken, columns: [{ ...column, numberDisplay: { thousands: "yes" } }] }],
    ["cell container", { ...broken, rows: [{ ...row, cells: [] }] }],
    ["cell value", { ...broken, rows: [{ ...row, cells: { [column.id]: { unexpected: true } } }] }],
    ["cell array element", { ...broken, rows: [{ ...row, cells: { [column.id]: [["nested"]] } }] }],
    ["allocation counter", { ...broken, nextColumnSeq: -1 }],
    ["column identifier", { ...broken, columns: [{ ...column, id: "wrong-prefix" }] }],
    ["timestamp type", { ...broken, rows: [{ ...row, createdAt: 123 }] }],
    ["timestamp value", { ...broken, rows: [{ ...row, updatedAt: "yesterday" }] }],
  ])("skips a malformed %s without losing other tables", async (_label, damagedTable) => {
    const first = savedTable("table-first");
    const last = savedTable("table-last");
    const raw = ` ${JSON.stringify({ tables: [first, damagedTable, last] }, null, 2)}\n`;
    const { bridge, addTable, storage, localStorage } = openSavedBridge(raw);

    await expect(bridge.listTables()).resolves.toMatchObject([{ id: first.id }, { id: last.id }]);
    await expect(bridge.snapshotTable(last.id, {})).resolves.toMatchObject({ page: { rows: last.rows } });
    expect(storage.get(STORAGE_KEY) === raw).toBe(true);
    const newId = await addTable();

    expect(localStorage.setItem.mock.calls.map(([key]) => key)).toEqual([BACKUP_KEY, STORAGE_KEY]);
    expect(storage.get(BACKUP_KEY) === raw).toBe(true);
    const saved: unknown = JSON.parse(storage.get(STORAGE_KEY)!);
    expect(saved).toMatchObject({ tables: [{ id: first.id }, { id: last.id }, { id: newId }] });
  });

  it.each(["", "{", "[]", '{"tables":null}'])("can start fresh with a malformed root (%j)", async (raw) => {
    const { bridge, addTable, storage } = openSavedBridge(raw);

    await expect(bridge.listTables()).resolves.toEqual([]);
    const id = await addTable();

    expect(storage.get(BACKUP_KEY) === raw).toBe(true);
    const saved: unknown = JSON.parse(storage.get(STORAGE_KEY)!);
    expect(saved).toMatchObject({ tables: [{ id }] });
  });

  it.each(["throws", "is not recorded", "already differs"])(
    "keeps the source intact when backup %s",
    async (failure) => {
      const retained = savedTable("table-keep");
      const raw = JSON.stringify({ tables: [retained, null] });
      const earlierBackup = "Earlier backup";
      const { bridge, addTable, storage, localStorage } = openSavedBridge(
        raw,
        failure === "already differs" ? earlierBackup : undefined
      );
      const write = localStorage.setItem.getMockImplementation()!;
      localStorage.setItem.mockImplementation((key, value) => {
        if (key !== BACKUP_KEY) return write(key, value);
        if (failure === "throws") throw new Error("Storage full");
      });

      await expect(bridge.listTables()).resolves.toMatchObject([{ id: retained.id }]);
      const id = await addTable();
      await expect(bridge.listTables()).resolves.toMatchObject([{ id: retained.id }, { id }]);
      expect(storage.get(STORAGE_KEY) === raw).toBe(true);
      expect(localStorage.setItem.mock.calls.map(([key]) => key)).toEqual(
        failure === "already differs" ? [] : [BACKUP_KEY]
      );
      expect(storage.get(BACKUP_KEY) === (failure === "already differs" ? earlierBackup : undefined)).toBe(true);

      localStorage.setItem.mockClear();
      localStorage.setItem.mockImplementation(write);
      await addTable("Another table");
      expect(localStorage.setItem).not.toHaveBeenCalled();
    }
  );

  it("can save when the exact original is already backed up", async () => {
    const raw = "{";
    const { addTable, storage, localStorage } = openSavedBridge(raw, raw);
    await addTable();
    expect(storage.get(BACKUP_KEY) === raw).toBe(true);
    expect(localStorage.setItem.mock.calls.map(([key]) => key)).toEqual([STORAGE_KEY]);
  });

  it("does not write when the source could not be read", async () => {
    const raw = '{"tables":[]}';
    const { addTable, bridge, storage, localStorage } = openSavedBridge(raw);
    localStorage.getItem.mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });

    const id = await addTable();
    await expect(bridge.listTables()).resolves.toMatchObject([{ id }]);
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(storage.get(STORAGE_KEY) === raw).toBe(true);
  });

  it("does not replace a source that changed after a damaged snapshot was loaded", async () => {
    const { addTable, bridge, storage, localStorage } = openSavedBridge("{");
    await expect(bridge.listTables()).resolves.toEqual([]);
    const newerSource = JSON.stringify({ tables: [savedTable("table-newer")] });
    storage.set(STORAGE_KEY, newerSource);

    await addTable();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(storage.get(STORAGE_KEY) === newerSource).toBe(true);
  });

  it("keeps stale references and cells written before a schema change", async () => {
    const target = savedTable("table-target");
    const source = savedTable("table-source");
    const sourceColumn = source.columns[0]!;
    source.columns = [
      {
        ...sourceColumn,
        nullable: false,
        reference: { kind: "row", tableId: target.id, displayColumnId: target.columns[0]!.id, many: true },
      },
      {
        ...sourceColumn,
        id: `c-${source.id}-2`,
        position: 1,
        revision: "rev-6",
        reference: { kind: "enum", tableId: "table-missing-catalog", many: false },
      },
    ];
    target.columns = [];
    target.rows = [];
    source.rows[0]!.cells = { [sourceColumn.id]: "old scalar", [source.columns[1]!.id]: ["old", "options"] };
    const raw = JSON.stringify({ tables: [source, target] });
    const { bridge, addTable, storage, localStorage } = openSavedBridge(raw);

    await expect(bridge.snapshotTable(source.id, {})).resolves.toMatchObject({
      columns: source.columns,
      page: { rows: source.rows },
    });
    await addTable();

    expect(localStorage.setItem.mock.calls.map(([key]) => key)).toEqual([STORAGE_KEY]);
    const saved: unknown = JSON.parse(storage.get(STORAGE_KEY)!);
    expect(saved).toMatchObject({ tables: [source, target, { name: "New table" }] });
  });

  it("returns a rejecting promise when bridge initialization fails", async () => {
    const { bridge } = openSavedBridge('{"tables":[]}');
    vi.spyOn(crypto, "getRandomValues").mockImplementation(() => {
      throw new Error("Randomness unavailable");
    });
    const request = bridge.listTables();
    await expect(request).rejects.toThrow("Randomness unavailable");
  });
});
