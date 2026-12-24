import type { NamedViewConfig } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { createColumn } from "../src/memory-bridge/bridge-schema";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildConversions } from "../src/memory-bridge/conversion-engine";
import { buildCore } from "../src/memory-bridge/core";
import { getViewStore } from "../src/memory-bridge/views";
import { ctx } from "./database-bridge-helpers";

const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };

function setup() {
  const core = buildCore();
  const tableId = createTable(core, { name: "Table" }, ctx()).result.id;
  const store = getViewStore(core);
  const session = store.session({ ownerId: "a", sessionId: "a", grants });
  return { core, tableId, store, session };
}

describe("named view validation", () => {
  it("rejects malformed configs on create and both save paths without mutation", async () => {
    const { tableId, session } = setup();
    const common = (await session.listViews(tableId)).common;
    const personal = await session.createView(tableId, { name: "Personal", config: common.config }, ctx());
    const malformed: unknown[] = [
      { filter: null },
      { filter: { logic: "and", conditions: [], groups: [{ logic: "or", conditions: [null] }] } },
      { filter: { logic: "and", conditions: [{ columnId: "x", op: "eq", value: Infinity }] } },
      { filter: { logic: "and", conditions: [{ columnId: "x", op: "eq", value: { nested: undefined } }] } },
      { filter: { logic: "and", conditions: [{ columnId: "x", op: "eq", value: new Date() }] } },
      { sort: [{ fieldId: "x", direction: "sideways" }] },
      { sort: [{ fieldId: "x", direction: "asc", nulls: "middle" }] },
      { board: { ...common.config.board, laneOrder: [3] } },
      { board: { ...common.config.board, detailFieldIds: [null] } },
      { grid: { columnWidths: ["wide"] } },
      { grid: { columnOrder: [null] } },
      { grid: { rowHeight: "tall" } },
      { grid: { rowHeight: null } },
      { kind: "calendar" },
    ];
    const before = await session.listViews(tableId);
    for (const patch of malformed) {
      const config = { ...common.config, ...(patch as object) } as NamedViewConfig;
      await expect(session.createView(tableId, { name: "Bad", config }, ctx())).rejects.toMatchObject({
        code: "validation",
      });
      for (const view of [common, personal]) {
        await expect(
          session.saveView(tableId, view.id, { name: view.name, config, expectedRevision: view.revision }, ctx())
        ).rejects.toMatchObject({ code: "validation" });
      }
    }
    expect(await session.listViews(tableId)).toEqual(before);
  });

  it("retains independent card and dialog fields on copy and save", async () => {
    const { tableId, session } = setup();
    const { common } = await session.listViews(tableId);
    const config = { ...common.config, board: { ...common.config.board, fieldIds: ["a"], detailFieldIds: ["b"] } };
    const copy = await session.createView(tableId, { name: "Personal", config }, ctx());
    expect(copy.config.board).toEqual(config.board);
    const board = { ...config.board, detailFieldIds: [] };
    await session.saveView(
      tableId,
      copy.id,
      { name: copy.name, config: { ...config, board }, expectedRevision: copy.revision },
      ctx()
    );
    expect((await session.listViews(tableId)).personal[0]?.config.board).toEqual(board);
  });

  it("validates legacy before marking migration complete and accepts schema-independent filters", async () => {
    const { tableId, store, session } = setup();
    const legacy = { filter: null } as unknown as Partial<NamedViewConfig>;
    const migrating = store.session({ ownerId: "b", sessionId: "b", grants, legacyPreferences: legacy });
    await expect(migrating.listViews(tableId)).rejects.toMatchObject({ code: "validation" });
    legacy.filter = { logic: "and", conditions: [{ columnId: "deleted", op: "unknown" }], groups: null };
    expect((await migrating.listViews(tableId)).personal[0]?.config.filter).toEqual(legacy.filter);
    expect((await session.listViews(tableId)).personal).toEqual([]);
  });

  it("does not allow a malformed private filter to break another owner's conversion", async () => {
    const { core, tableId, store, session } = setup();
    const column = createColumn(
      core,
      tableId,
      { column: { name: "Value", type: "text", position: 0, nullable: true } },
      ctx()
    ).result;
    const other = store.session({ ownerId: "b", sessionId: "b", grants });
    const config = (await other.listViews(tableId)).common.config;
    await expect(
      other.createView(
        tableId,
        { name: "Bad", config: { ...config, filter: null } as unknown as NamedViewConfig },
        ctx()
      )
    ).rejects.toMatchObject({ code: "validation" });
    const conversions = buildConversions(core, "a");
    const preview = await conversions.previewConversion(tableId, column.id, { target: { type: "integer" } });
    await expect(
      conversions.applyConversion(tableId, column.id, { previewId: preview.previewId }, ctx())
    ).resolves.toBeDefined();
    expect((await session.listViews(tableId)).personal).toEqual([]);
  });

  it("isolates failing invalidate and reconnect observers", async () => {
    const { tableId, store, session } = setup();
    const other = store.session({ ownerId: "a", sessionId: "b", grants });
    const invalidate = vi.fn();
    const reconnect = vi.fn();
    const fail = () => {
      throw new Error("observer failed");
    };
    await other.subscribePersonal(tableId, { onInvalidate: fail, onReconnect: fail });
    await other.subscribePersonal(tableId, { onInvalidate: invalidate, onReconnect: reconnect });
    const config = (await session.listViews(tableId)).common.config;
    await expect(session.createView(tableId, { name: "Private", config }, ctx())).resolves.toBeDefined();
    expect(invalidate).toHaveBeenCalledOnce();
    expect(() => store.reconnect("b")).not.toThrow();
    expect(reconnect).toHaveBeenCalledOnce();
  });
});
