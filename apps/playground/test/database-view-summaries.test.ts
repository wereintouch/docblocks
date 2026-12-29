import type { NamedViewConfig } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createColumn, deleteColumn, restoreDeletedColumn } from "../src/memory-bridge/bridge-schema";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import { getViewStore } from "../src/memory-bridge/views";
import { ctx } from "./database-bridge-helpers";

const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };

function setup() {
  const core = buildCore();
  const tableId = createTable(core, { name: "Table" }, ctx()).result.id;
  const column = (name: string) =>
    createColumn(core, tableId, { column: { name, type: "text", position: 0, nullable: true } }, ctx()).result.id;
  const visible = column("Visible");
  const hidden = column("Hidden");
  const store = getViewStore(core);
  return {
    core,
    tableId,
    visible,
    hidden,
    owner: store.session({ ownerId: "owner", sessionId: "owner", grants }),
    other: store.session({ ownerId: "other", sessionId: "other", grants }),
  };
}

describe("named view summaries", () => {
  it("rejects malformed or duplicate summary options on create and save", async () => {
    const { tableId, visible, owner } = setup();
    const { common } = await owner.listViews(tableId);
    const personal = await owner.createView(tableId, { name: "Personal", config: common.config }, ctx());
    const invalid = [
      null,
      {},
      [null],
      [{ columnId: visible }],
      [{ columnId: 1, op: "sum" }],
      [{ columnId: visible, op: "unknown" }],
      [
        { columnId: visible, op: "sum" },
        { columnId: visible, op: "average" },
      ],
    ];
    const before = await owner.listViews(tableId);
    for (const summaries of invalid) {
      const config = { ...common.config, grid: { summaries } } as NamedViewConfig;
      await expect(owner.createView(tableId, { name: "Invalid", config }, ctx())).rejects.toMatchObject({
        code: "validation",
      });
      for (const { id, name, revision } of [common, personal]) {
        await expect(
          owner.saveView(tableId, id, { name, config, expectedRevision: revision }, ctx())
        ).rejects.toMatchObject({ code: "validation" });
      }
    }
    expect(await owner.listViews(tableId)).toEqual(before);
  });

  it("repairs saved common and personal summaries on read, keeping hidden fields and unaffected revisions", async () => {
    const { core, tableId, visible, hidden, owner, other } = setup();
    const { common } = await owner.listViews(tableId);
    const stored = { columnId: hidden, op: "average" as const };
    const config: NamedViewConfig = {
      ...common.config,
      grid: { hiddenColumns: [hidden], summaries: [{ columnId: visible, op: "countFilled" }, stored] },
    };
    const saved = await owner.saveView(
      tableId,
      common.id,
      { name: common.name, expectedRevision: common.revision, config },
      ctx()
    );
    const privateView = await other.createView(tableId, { name: "Personal", config }, ctx());
    const untouched = await owner.createView(tableId, { name: "Untouched", config: common.config }, ctx());
    expect(saved.config.grid).toEqual(config.grid);
    expect(privateView.config.grid).toEqual(config.grid);

    await deleteColumn(core, tableId, visible, ctx());
    const repaired = await owner.listViews(tableId);
    const repairedPrivate = (await other.listViews(tableId)).personal[0];
    expect(repaired.common.config.grid).toEqual({ hiddenColumns: [hidden], summaries: [stored] });
    expect(repaired.common.revision).not.toBe(saved.revision);
    expect(repairedPrivate?.config.grid).toEqual(repaired.common.config.grid);
    expect(repairedPrivate?.revision).not.toBe(privateView.revision);
    expect(repaired.personal).toEqual([untouched]);

    await restoreDeletedColumn(core, tableId, visible, ctx());
    expect(await owner.listViews(tableId)).toEqual(repaired);
    expect((await other.listViews(tableId)).personal).toEqual([repairedPrivate]);
  });

  it("drops stale IDs from saves and preserves a deliberately empty summary list", async () => {
    const { tableId, owner } = setup();
    const { common } = await owner.listViews(tableId);
    const config: NamedViewConfig = {
      ...common.config,
      grid: { summaries: [{ columnId: "gone", op: "countEmpty" }] },
    };
    const personal = await owner.createView(tableId, { name: "Personal", config }, ctx());
    const shared = await owner.saveView(
      tableId,
      common.id,
      { name: common.name, expectedRevision: common.revision, config },
      ctx()
    );
    for (const view of [personal, shared]) expect(view.config.grid.summaries).toEqual([]);
    expect((await owner.listViews(tableId)).personal).toEqual([personal]);
  });
});
