// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { attach, createDoc, loadDoc } from "docblocks-core";
import type { DatabaseBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The stale view's repair: a column deleted OUTSIDE the grid (the
// consumer's admin / another bridge client) leaves the block's filter /
// sort over an unknown column. The bootstrap's first read rejects, the
// schema is read, the view normalized over it (the invalid columns drop —
// the filter's and the sort's alike), the read retries, and the document's
// attrs heal in one write.

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

const CREATED_AT = "2026-10-10T00:00:00.000Z";

function ctx(): MutationContext {
  return newMutationContext();
}

/** Polls the condition over the settled frames (the bridge's async writes). */
async function until(condition: () => unknown | Promise<unknown>, label: string): Promise<void> {
  const deadline = Date.now() + 3000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

type TestBridge = ReturnType<typeof createMemoryDatabaseBridge>;

/** Seeds the table: Title / Count + rows; the Count column is then deleted
 *  from the SCHEMA (the doc's view still references it). */
async function seedWithDeletedCount(bridge: TestBridge) {
  const table = await bridge.createTable({ name: "Tasks" }, ctx());
  const tableId = table.result.id;
  const title = await bridge.createColumn(
    tableId,
    { column: { name: "Title", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const count = await bridge.createColumn(
    tableId,
    { column: { name: "Count", type: "integer", position: 1, nullable: true } },
    ctx()
  );
  for (const [label, value] of [
    ["alpha", 1],
    ["beta", 2],
  ] as const) {
    await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [title.result.id]: label, [count.result.id]: value }, beforeRowId: null }] },
      ctx()
    );
  }
  // The consumer's admin deletes the column (outside the grid's UI).
  await bridge.deleteColumn(tableId, count.result.id, ctx());
  return { tableId, titleId: title.result.id, countId: count.result.id };
}

describe("the stale view's repair (a column deleted outside the grid)", () => {
  it("normalizes the filter and the sort over the fresh schema, retries the read, and heals the doc attrs", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedWithDeletedCount(bridge);
    const snapshots: string[] = [];
    let describeCalls = 0;
    const recording: DatabaseBridge = {
      ...bridge,
      describeTable: async (tableId) => {
        describeCalls += 1;
        return bridge.describeTable(tableId);
      },
      snapshotTable: async (tableId, query) => {
        snapshots.push(JSON.stringify(query.filter ?? null));
        return bridge.snapshotTable(tableId, query);
      },
    };
    const doc = createDoc({ id: "doc-stale-view", createdAt: CREATED_AT });
    const blockId = doc.insertBlock("database", {
      tableId: seeded.tableId,
      filter: {
        logic: "and",
        conditions: [
          { columnId: seeded.countId, op: "is", value: 2 },
          { columnId: seeded.titleId, op: "contains", value: "a" },
        ],
      },
      sort: [{ columnId: seeded.countId, direction: "desc" }],
    });
    render(
      <EditorProvider doc={doc} databaseBridge={recording}>
        <Editor />
      </EditorProvider>
    );
    const titleCells = () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          `[data-slot='docblocks/database-cell'][data-column-id='${seeded.titleId}']`
        ),
      ].map((cell) => cell.textContent);

    // The first read stands the stale view (the reject), the schema read
    // follows, the retry carries the normalized view (the dead column's
    // condition and sort key dropped; the surviving condition stands).
    await until(() => titleCells().length === 2 && describeCalls === 1, "the repaired load");
    // The stale read stands first; every read after the repair (the
    // retry and the repair write's echo) stands the clean view (the
    // surviving condition kept, the dead column's condition / sort key
    // gone).
    expect(snapshots[0]).toContain(seeded.countId);
    expect(snapshots.slice(1).every((query) => !query.includes(seeded.countId))).toBe(true);
    expect(snapshots[1]).toContain(seeded.titleId);
    // The attrs heal: the filter keeps the valid condition, the sort is
    // empty (the deleted column's key dropped).
    await until(() => {
      const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
      return attrs.sort?.length === 0 && attrs.filter?.conditions.length === 1;
    }, "the repair's write");
    const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
    expect(attrs.filter).toEqual({
      logic: "and",
      conditions: [{ columnId: seeded.titleId, op: "contains", value: "a" }],
    });
    // The filter's UI stands the repaired view (the invalid column is gone).
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-filter']")!);
    await until(
      () => document.querySelector("[data-slot='docblocks/filter-condition']") !== null,
      "the filter's popover"
    );
    expect(document.querySelectorAll("[data-slot='docblocks/filter-condition']")).toHaveLength(1);
  });

  it("recovers rows from a stale filter in view mode without writing the document or transport", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedWithDeletedCount(bridge);
    const snapshot = vi.spyOn(bridge, "snapshotTable");
    const source = createDoc({ id: "doc-stale-view-read-only", createdAt: CREATED_AT });
    source.insertBlock("database", {
      tableId: seeded.tableId,
      filter: {
        logic: "and",
        conditions: [
          { columnId: seeded.countId, op: "is", value: 2 },
          { columnId: seeded.titleId, op: "is", value: "alpha" },
        ],
      },
      sort: [{ columnId: seeded.countId, direction: "desc" }],
    });
    const doc = loadDoc(source.encode());
    const before = doc.toJSON();
    const sendUpdate = vi.fn();
    const changes = vi.fn();
    const session = attach(doc, {
      connect: async () => undefined,
      disconnect: () => undefined,
      sendUpdate,
      onUpdate: () => () => undefined,
      getLocalStateVector: () => new Uint8Array(),
      setAwareness: () => undefined,
      onAwareness: () => () => undefined,
    });
    sendUpdate.mockClear();
    const unsubscribe = doc.onChange(changes);
    try {
      render(
        <EditorProvider doc={doc} databaseBridge={bridge} mode="view">
          <Editor />
        </EditorProvider>
      );
      const titleCells = () =>
        [...document.querySelectorAll(`[data-slot='docblocks/database-cell'][data-column-id='${seeded.titleId}']`)].map(
          (cell) => cell.textContent
        );
      await until(() => titleCells().includes("alpha"), "the normalized read");
      expect(titleCells()).toEqual(["alpha"]);
      expect(snapshot.mock.calls[0]?.[1].sort?.[0]?.fieldId).toBe(seeded.countId);
      expect(snapshot.mock.calls[1]?.[1].filter?.conditions).toEqual([
        { columnId: seeded.titleId, op: "is", value: "alpha" },
      ]);
      expect.soft(changes).not.toHaveBeenCalled();
      expect.soft(sendUpdate).not.toHaveBeenCalled();
      expect.soft(doc.canUndo).toBe(false);
      expect(doc.toJSON()).toEqual(before);
    } finally {
      unsubscribe();
      session.detach();
    }
  });

  it("stands the canonical empty filter when every condition's column is gone", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedWithDeletedCount(bridge);
    const doc = createDoc({ id: "doc-stale-view-all", createdAt: CREATED_AT });
    const blockId = doc.insertBlock("database", {
      tableId: seeded.tableId,
      filter: { logic: "or", conditions: [{ columnId: seeded.countId, op: "is", value: 2 }] },
    });
    render(
      <EditorProvider doc={doc} databaseBridge={bridge}>
        <Editor />
      </EditorProvider>
    );
    const titleCells = () =>
      document.querySelectorAll(`[data-slot='docblocks/database-cell'][data-column-id='${seeded.titleId}']`);
    // The filter left nothing: the canonical empty payload stands (the
    // `and` logic matches everything — an empty `or` would match nothing).
    await until(() => titleCells().length === 2, "the unfiltered rows");
    await until(() => {
      const attrs = (doc.getBlock(blockId) as DatabaseBlock).attrs;
      return attrs.filter !== undefined && attrs.filter.conditions.length === 0 && attrs.filter.logic === "and";
    }, "the repair's write");
  });
});
