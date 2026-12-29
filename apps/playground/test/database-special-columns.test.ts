import type { ColumnCreateInput, DatabaseBridge } from "docblocks-react-ui";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { createPersistentDatabaseBridge } from "../src/persistent-bridge";
import { ctx } from "./database-bridge-helpers";
import { exactBridge } from "./database-exact-helpers";

const RATING = { style: "heart", color: "#A1b2c3", max: 12 } as const;
const CONTACTS = {
  user: "user:opaque/1",
  url: "not a URL",
  email: "not an email address",
  phone: "001 23 ext 456",
};

async function createColumn(
  bridge: DatabaseBridge,
  tableId: string,
  type: string,
  settings?: Partial<ColumnCreateInput["column"]>
) {
  const { result } = await bridge.createColumn(
    tableId,
    { column: { name: type, type, position: 0, nullable: true, ...settings } },
    ctx()
  );
  return result;
}

async function addRows(bridge: DatabaseBridge, tableId: string, ...rows: Record<string, unknown>[]) {
  const { result } = await bridge.batchRows(tableId, { ops: rows.map((row) => ({ op: "create", row })) }, ctx());
  return result.rows;
}

async function seedSpecialColumns(bridge: DatabaseBridge) {
  const { result: table } = await bridge.createTable({ name: "Reviews" }, ctx());
  const rating = await createColumn(bridge, table.id, "rating", { rating: RATING });
  const contacts = [];
  for (const [type, value] of Object.entries(CONTACTS)) {
    const column = await createColumn(bridge, table.id, type);
    contacts.push({ type, id: column.id, value });
  }
  return { tableId: table.id, ratingId: rating.id, contacts };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(["classic", "exact"] as const)("special columns (%s)", (profile) => {
  async function setup() {
    const bridge = profile === "exact" ? await exactBridge() : createMemoryDatabaseBridge();
    return { bridge, ...(await seedSpecialColumns(bridge)) };
  }

  it("rejects malformed or inapplicable rating settings without changing the table", async () => {
    const { bridge, tableId, ratingId, contacts } = await setup();
    const before = await bridge.snapshotTable(tableId, {});
    for (const setting of [
      null,
      { ...RATING, style: "circle" },
      { ...RATING, color: "#123" },
      { ...RATING, color: "#123456\n" },
      { ...RATING, color: "#12345678" },
      { ...RATING, max: 0 },
      { ...RATING, max: 1.5 },
      { ...RATING, max: 101 },
      { ...RATING, max: "5" },
    ]) {
      const rating = setting as typeof RATING;
      await expect(createColumn(bridge, tableId, "rating", { rating })).rejects.toMatchObject({ code: "validation" });
      await expect(bridge.updateColumn(tableId, ratingId, { rating }, ctx())).rejects.toMatchObject({
        code: "validation",
      });
    }
    await expect(createColumn(bridge, tableId, "text", { rating: RATING })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(bridge.updateColumn(tableId, contacts[0]!.id, { rating: RATING }, ctx())).rejects.toMatchObject({
      code: "validation",
    });
    await expect(bridge.snapshotTable(tableId, {})).resolves.toEqual(before);
  });

  it("uses the default bound for omitted and reset ratings and rejects lowering below stored values", async () => {
    const { bridge, tableId, ratingId } = await setup();
    const implicit = await createColumn(bridge, tableId, "rating");
    const [row] = await addRows(bridge, tableId, { [ratingId]: 12, [implicit.id]: 5 });
    const before = await bridge.snapshotTable(tableId, {});
    await expect(addRows(bridge, tableId, { [implicit.id]: 6 })).rejects.toMatchObject({ code: "validation" });
    for (const patch of [{ rating: { ...RATING, max: 11 } }, { clear: ["rating"] as const }]) {
      await expect(bridge.updateColumn(tableId, ratingId, { ...patch, name: "Changed" }, ctx())).rejects.toMatchObject({
        code: "validation",
      });
    }
    await expect(bridge.snapshotTable(tableId, {})).resolves.toEqual(before);

    await bridge.batchRows(tableId, { ops: [{ op: "update", rowId: row!.id, cells: { [ratingId]: 5 } }] }, ctx());
    const reset = await bridge.updateColumn(tableId, ratingId, { clear: ["rating"] }, ctx());
    expect(reset.result).not.toHaveProperty("rating");
    await expect(addRows(bridge, tableId, { [ratingId]: 6 })).rejects.toMatchObject({ code: "validation" });
  });

  it("stores rating numbers, opaque user IDs and contact strings; rejects invalid cell writes atomically", async () => {
    const { bridge, tableId, ratingId, contacts } = await setup();
    const cells = Object.fromEntries(contacts.map(({ id, value }) => [id, value]));
    const [row] = await addRows(bridge, tableId, { ...cells, [ratingId]: 12 });
    const nullCells = Object.fromEntries([ratingId, ...contacts.map(({ id }) => id)].map((id) => [id, null]));
    await addRows(bridge, tableId, nullCells);
    const before = await bridge.snapshotTable(tableId, {});
    expect(before.page.rows.map((entry) => entry.cells)).toEqual([{ ...cells, [ratingId]: 12 }, nullCells]);

    for (const [id, invalid] of [
      ...["5", 0, 1.5, 13, true, [5]].map((value) => [ratingId, value] as const),
      ...contacts.map(({ id }) => [id, 42] as const),
      [contacts[0]!.id, "  \t\n"] as const,
    ]) {
      await expect(
        bridge.batchRows(
          tableId,
          {
            ops: [
              { op: "create", row: {} },
              { op: "update", rowId: row!.id, cells: { [id]: invalid } },
            ],
          },
          ctx()
        )
      ).rejects.toMatchObject({ code: "validation", path: "ops[1]" });
    }
    await expect(bridge.snapshotTable(tableId, {})).resolves.toEqual(before);
  });

  it("sorts ratings numerically and contact values lexically, and filters by their declared operators", async () => {
    const { bridge, tableId, ratingId, contacts } = await setup();
    const cells = (value: string) => Object.fromEntries(contacts.map(({ id }) => [id, value]));
    const nullCells = Object.fromEntries(contacts.map(({ id }) => [id, null]));
    const [high, low, empty] = await addRows(
      bridge,
      tableId,
      { ...cells("a@example.test"), [ratingId]: 12 },
      { ...cells("z@example.test"), [ratingId]: 2 },
      { ...nullCells, [ratingId]: null }
    );
    const rowIds = async (query: Parameters<DatabaseBridge["snapshotTable"]>[1]) =>
      (await bridge.snapshotTable(tableId, query)).page.rows.map(({ id }) => id);
    const filtered = (columnId: string, op: string, value?: unknown) =>
      rowIds({ filter: { logic: "and", conditions: [{ columnId, op, ...(value === undefined ? {} : { value }) }] } });
    expect(await rowIds({ sort: [{ fieldId: ratingId, direction: "asc" }] })).toEqual([low!.id, high!.id, empty!.id]);
    expect(await filtered(ratingId, ">", 2)).toEqual([high!.id]);
    expect(await filtered(ratingId, "<", 5)).toEqual([low!.id]);
    expect(await filtered(ratingId, "between", [10, 12])).toEqual([high!.id]);
    await expect(filtered(ratingId, ">", "2")).rejects.toMatchObject({ code: "invalid_filter" });
    const { page } = await bridge.snapshotTable(tableId, {});
    expect(page.semantics.operatorsByColumnType.rating).toContainEqual({ id: "between", valueKind: "list" });
    for (const { id, type } of contacts) {
      expect(await rowIds({ sort: [{ fieldId: id, direction: "asc" }] })).toEqual([high!.id, low!.id, empty!.id]);
      expect(await filtered(id, "empty")).toEqual([empty!.id]);
      expect(
        await filtered(id, type === "user" ? "is" : "starts with", type === "user" ? "a@example.test" : "a")
      ).toEqual([high!.id]);
    }
  });

  it("uses reference writes and filters for links whose type names also describe special columns", async () => {
    const { bridge, tableId } = await setup();
    const { result: target } = await bridge.createTable({ name: "Linked records" }, ctx());
    const [linked] = await addRows(bridge, target.id, {});
    const link = { kind: "row", tableId: target.id, many: false } as const;
    const ratingLink = await createColumn(bridge, tableId, "rating", { reference: link });
    const userLinks = await createColumn(bridge, tableId, "user", { reference: { ...link, many: true } });
    const cells = { [ratingLink.id]: linked!.id, [userLinks.id]: [linked!.id] };
    const [source] = await addRows(bridge, tableId, cells);

    for (const columnId of [ratingLink.id, userLinks.id]) {
      const filter = { logic: "and" as const, conditions: [{ columnId, op: "is", value: linked!.id }] };
      await expect(bridge.snapshotTable(tableId, { filter })).resolves.toMatchObject({
        page: { rows: [{ id: source!.id, cells }] },
      });
      await expect(bridge.updateColumn(tableId, columnId, { clear: ["reference"] }, ctx())).rejects.toMatchObject({
        code: "validation",
      });
    }
    await expect(createColumn(bridge, tableId, "rating", { reference: link, rating: RATING })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(bridge.updateColumn(tableId, ratingLink.id, { rating: RATING }, ctx())).rejects.toMatchObject({
      code: "validation",
    });
  });

  it("compares user IDs by identity, not as dates", async () => {
    const { bridge, tableId, contacts } = await setup();
    const userId = contacts[0]!.id;
    await addRows(bridge, tableId, { [userId]: "2000-01-01T00:00:00Z" });
    const { page } = await bridge.snapshotTable(tableId, {
      filter: { logic: "and", conditions: [{ columnId: userId, op: "is", value: "2000-01-01T00:00:00+00:00" }] },
    });
    expect(page.rows).toEqual([]);
  });
});

it("retains special columns, rating settings and values after a storage reload", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    setTimeout,
    clearTimeout,
  });
  const bridge = createPersistentDatabaseBridge();
  const { tableId, ratingId, contacts } = await seedSpecialColumns(bridge);
  const cells = { ...Object.fromEntries(contacts.map(({ id, value }) => [id, value])), [ratingId]: 12 };
  const [row] = await addRows(bridge, tableId, cells);
  await vi.runAllTimersAsync();

  const fresh = createPersistentDatabaseBridge();
  const snapshot = await fresh.snapshotTable(tableId, {});
  expect(snapshot.columns.find(({ id }) => id === ratingId)).toMatchObject({ type: "rating", rating: RATING });
  for (const { id, type } of contacts) expect(snapshot.columns.find((column) => column.id === id)?.type).toBe(type);
  expect(snapshot.page.rows).toMatchObject([{ id: row!.id, cells }]);
  await expect(addRows(fresh, tableId, { [ratingId]: 13 })).rejects.toMatchObject({ code: "validation" });
});

it("does not restore saved ratings or mentions with invalid stored values", async () => {
  const source = createMemoryDatabaseBridge();
  const { tableId, ratingId, contacts } = await seedSpecialColumns(source);
  await addRows(source, tableId, { [ratingId]: 12, [contacts[0]!.id]: "person:1" });
  for (const [id, invalid] of [
    [ratingId, 13],
    [contacts[0]!.id, " "],
  ] as const) {
    const snapshot = source.captureSnapshot();
    expect(snapshot.tables[0]).toHaveProperty("schemaVersion", 1);
    snapshot.tables[0]!.rows[0]!.cells[id] = invalid;
    const onRestoreError = vi.fn();
    const fresh = createMemoryDatabaseBridge({ snapshot, onRestoreError });
    expect(onRestoreError).toHaveBeenCalledOnce();
    expect(await fresh.listTables()).toEqual([]);
  }
});
