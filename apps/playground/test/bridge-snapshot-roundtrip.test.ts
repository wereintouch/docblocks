import type { CellMap } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import type { MemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";

async function createSnapshotTextTable(bridge: MemoryDatabaseBridge, name: string) {
  const { result: table } = await bridge.createTable({ name }, ctx());
  const { result: label } = await bridge.createColumn(
    table.id,
    { column: { name: "Label", type: "text", position: 0, nullable: true } },
    ctx()
  );
  return { tableId: table.id, labelId: label.id };
}

async function appendSnapshotRow(bridge: MemoryDatabaseBridge, tableId: string, cells: CellMap) {
  const { result } = await bridge.batchRows(tableId, { ops: [{ op: "create", row: cells, beforeRowId: null }] }, ctx());
  return result.rows[0]!;
}

async function createSnapshotRowLink(
  bridge: MemoryDatabaseBridge,
  tableId: string,
  name: string,
  target: { tableId: string; labelId: string }
) {
  const { result } = await bridge.createColumn(
    tableId,
    {
      column: {
        name,
        type: "text",
        position: 1,
        nullable: true,
        reference: { kind: "row", tableId: target.tableId, displayColumnId: target.labelId, many: false },
      },
    },
    ctx()
  );
  return result;
}

describe("bridge snapshot round-trip", () => {
  it("keeps an automatically created enum catalog hidden and restores the chosen option and display", async () => {
    const source = createMemoryDatabaseBridge();
    const { result: tasks } = await source.createTable({ name: "Tasks" }, ctx());
    const { result: status } = await source.createColumn(
      tasks.id,
      {
        column: { name: "Status", type: "text", position: 0, nullable: true, reference: { kind: "enum", many: false } },
        enumOptions: [{ name: "In progress", color: "#f4e07d" }],
      },
      ctx()
    );
    const reference = status.reference!;
    const { tableId: catalogId, displayColumnId, colorColumnId } = reference;
    const option = (await source.snapshotTable(catalogId, {})).page.rows[0]!;
    const task = await appendSnapshotRow(source, tasks.id, { [status.id]: option.id });

    const fresh = createMemoryDatabaseBridge({ snapshot: source.captureSnapshot() });

    expect(await fresh.listTables()).toMatchObject([{ id: tasks.id }]);
    const restoredTasks = await fresh.snapshotTable(tasks.id, {});
    expect(restoredTasks.columns).toMatchObject([{ id: status.id, reference }]);
    expect(restoredTasks.page.rows).toMatchObject([{ id: task.id, cells: { [status.id]: option.id } }]);
    const restoredCatalog = await fresh.snapshotTable(catalogId, {});
    expect(restoredCatalog.table).toMatchObject({ id: catalogId, system: true });
    expect(restoredCatalog.page.rows).toMatchObject([
      { id: option.id, cells: { [displayColumnId!]: "In progress", [colorColumnId!]: "#f4e07d" } },
    ]);
    expect(await fresh.resolveRowDisplay(catalogId, { rowIds: [option.id], displayColumn: displayColumnId })).toEqual({
      [option.id]: "In progress",
    });
  });

  it("restores both sides of mutual references without losing the unrelated table", async () => {
    const source = createMemoryDatabaseBridge();
    const a = await createSnapshotTextTable(source, "Artists");
    const b = await createSnapshotTextTable(source, "Galleries");
    const unrelated = await createSnapshotTextTable(source, "Notes");
    const aToB = await createSnapshotRowLink(source, a.tableId, "Gallery", b);
    const bToA = await createSnapshotRowLink(source, b.tableId, "Artist", a);
    const artist = await appendSnapshotRow(source, a.tableId, { [a.labelId]: "Ada" });
    const gallery = await appendSnapshotRow(source, b.tableId, { [b.labelId]: "North", [bToA.id]: artist.id });
    await source.batchRows(
      a.tableId,
      { ops: [{ op: "update", rowId: artist.id, cells: { [aToB.id]: gallery.id } }] },
      ctx()
    );
    const note = await appendSnapshotRow(source, unrelated.tableId, { [unrelated.labelId]: "Keep this note" });

    const fresh = createMemoryDatabaseBridge({ snapshot: source.captureSnapshot() });

    const [restoredA, restoredB, restoredNotes] = await Promise.all([
      fresh.snapshotTable(a.tableId, {}),
      fresh.snapshotTable(b.tableId, {}),
      fresh.snapshotTable(unrelated.tableId, {}),
    ]);
    expect(restoredNotes.page.rows).toMatchObject([{ id: note.id, cells: { [unrelated.labelId]: "Keep this note" } }]);
    expect(restoredA.columns.find((column) => column.id === aToB.id)?.reference).toEqual(aToB.reference);
    expect(restoredB.columns.find((column) => column.id === bToA.id)?.reference).toEqual(bToA.reference);
    expect(restoredA.page.rows).toMatchObject([
      { id: artist.id, cells: { [a.labelId]: "Ada", [aToB.id]: gallery.id } },
    ]);
    expect(restoredB.page.rows).toMatchObject([
      { id: gallery.id, cells: { [b.labelId]: "North", [bToA.id]: artist.id } },
    ]);
  });

  it("keeps row order and resolves an external link to the original row after a move", async () => {
    const source = createMemoryDatabaseBridge();
    const people = await createSnapshotTextTable(source, "People");
    const tasks = await createSnapshotTextTable(source, "Tasks");
    const owner = await createSnapshotRowLink(source, tasks.tableId, "Owner", people);
    const ada = await appendSnapshotRow(source, people.tableId, { [people.labelId]: "Ada" });
    const grace = await appendSnapshotRow(source, people.tableId, { [people.labelId]: "Grace" });
    const task = await appendSnapshotRow(source, tasks.tableId, { [tasks.labelId]: "Review", [owner.id]: ada.id });
    await source.batchRows(people.tableId, { ops: [{ op: "move", rowId: grace.id, beforeRowId: ada.id }] }, ctx());

    const fresh = createMemoryDatabaseBridge({ snapshot: source.captureSnapshot() });

    const restoredPeople = await fresh.snapshotTable(people.tableId, {});
    expect(restoredPeople.page.rows).toMatchObject([
      { id: grace.id, cells: { [people.labelId]: "Grace" } },
      { id: ada.id, cells: { [people.labelId]: "Ada" } },
    ]);
    const restoredTasks = await fresh.snapshotTable(tasks.tableId, {});
    expect(restoredTasks.page.rows).toMatchObject([
      { id: task.id, cells: { [tasks.labelId]: "Review", [owner.id]: ada.id } },
    ]);
    expect(await fresh.resolveRowDisplay(people.tableId, { rowIds: [ada.id], displayColumn: people.labelId })).toEqual({
      [ada.id]: "Ada",
    });
  });

  it("delivers committed events even if the persistence callback fails", async () => {
    let failSave = false;
    const bridge = createMemoryDatabaseBridge({
      onCommit: () => {
        if (failSave) throw new Error("save failed");
      },
    });
    const { tableId, labelId } = await createSnapshotTextTable(bridge, "People");
    const snapshot = await bridge.snapshotTable(tableId, {});
    const received: string[] = [];
    const handle = bridge.subscribeTable(
      tableId,
      { afterSeq: snapshot.page.asOfSeq },
      {
        ready() {},
        reset() {},
        status() {},
        error() {},
        event(envelope) {
          received.push(envelope.operationId!);
        },
      }
    );
    failSave = true;
    const mutation = ctx();
    try {
      await expect(
        bridge.batchRows(tableId, { ops: [{ op: "create", row: { [labelId]: "Ada" } }] }, mutation)
      ).rejects.toThrow("save failed");
      expect(received).toEqual([mutation.operationId]);
      expect(await bridge.getOperationStatus(mutation.operationId)).toMatchObject({ state: "committed" });
    } finally {
      handle.unsubscribe();
    }
  });

  it("restores a sparse row beyond the batch limit and allocates new ids above it", async () => {
    const source = createMemoryDatabaseBridge();
    const { tableId, labelId } = await createSnapshotTextTable(source, "Archive");
    await appendSnapshotRow(source, tableId, { [labelId]: "Saved row" });
    const { maxBatchOps } = (await source.describeProtocol()).limits;
    const savedSequence = maxBatchOps + 2;
    const idPrefix = `r-${tableId}-`;
    const savedId = `${idPrefix}${savedSequence}`;
    const saved = source.captureSnapshot().tables[0]!;
    // Prior snapshots persisted only live IDs, without allocation counters.
    const fresh = createMemoryDatabaseBridge({
      snapshot: {
        tables: [
          {
            id: saved.id,
            name: saved.name,
            columns: saved.columns,
            rows: saved.rows.map((row) => ({ ...row, id: savedId })),
          },
        ],
      },
    });

    expect((await fresh.snapshotTable(tableId, {})).page.rows).toMatchObject([
      { id: savedId, cells: { [labelId]: "Saved row" } },
    ]);
    const added = await appendSnapshotRow(fresh, tableId, { [labelId]: "New row" });
    expect(added.id.startsWith(idPrefix)).toBe(true);
    expect(Number(added.id.slice(idPrefix.length))).toBeGreaterThan(savedSequence);
    expect((await fresh.snapshotTable(tableId, {})).page.rows).toMatchObject([
      { id: savedId, cells: { [labelId]: "Saved row" } },
      { id: added.id, cells: { [labelId]: "New row" } },
    ]);
  });
});
