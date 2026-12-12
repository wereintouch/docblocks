import { DBX_REVISION } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { withFormulaProjection, withViewerProjection } from "../src/memory-bridge/formula-demo";
import { createMemoryDatabaseBridge } from "../src/memory-bridge/memory-bridge";

const projection = { revision: DBX_REVISION, scalarProfile: "exact-v1" } as const;
const ctx = (operationId: string) => ({ operationId, issuedAt: new Date().toISOString() });

describe("named views demo viewer", () => {
  it("isolates personal views, denies common saves and shares table watches", async () => {
    const memory = createMemoryDatabaseBridge();
    const editor = await withFormulaProjection(memory, true).openProjection!(projection);
    const viewer = withViewerProjection(memory);
    const projected = await viewer.openProjection!(projection);
    const capabilities = (await projected.describeProtocol()).capabilities;
    expect(capabilities).toContain("namedViewsV1");
    expect(capabilities).not.toContain("formulaV1");
    expect(capabilities).not.toContain("reversibleEditsV1");
    const table = (await editor.createTable({ name: "Demo" }, ctx("table"))).result;
    const editorViews = editor.extensions!.views!;
    const viewerViews = projected.extensions!.views!;
    const common = (await viewerViews.listViews(table.id)).common;
    const created = await viewerViews.createView(table.id, { name: "Mine", config: common.config }, ctx("personal"));
    expect((await viewerViews.listViews(table.id)).personal).toEqual([created]);
    expect((await editorViews.listViews(table.id)).personal).toEqual([]);
    await expect(
      viewerViews.saveView(
        table.id,
        common.id,
        { name: "No", config: common.config, expectedRevision: common.revision },
        ctx("denied")
      )
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await projected.describeTable(table.id)).toEqual(await editor.describeTable(table.id));
    const snapshot = await projected.snapshotTable(table.id, {});
    const event = vi.fn();
    const handle = projected.subscribeTable(
      table.id,
      { afterSeq: snapshot.page.asOfSeq },
      { event, ready: vi.fn(), status: vi.fn(), reset: vi.fn(), error: vi.fn() }
    );
    await editor.renameTable(table.id, { name: "Changed" }, ctx("rename"));
    expect(event).toHaveBeenCalled();
    handle.unsubscribe();
  });

  it("keeps named views out of classic and formula-only bridges", async () => {
    const memory = createMemoryDatabaseBridge();
    const formula = await withFormulaProjection(memory).openProjection!(projection);
    expect(memory.extensions?.views).toBeUndefined();
    expect(formula.extensions?.views).toBeUndefined();
    expect((await formula.describeProtocol()).capabilities).not.toContain("namedViewsV1");
    expect((await memory.describeProtocol()).capabilities).not.toContain("namedViewsV1");
  });

  it("keeps all table writes and privileged extensions unavailable, even after nested projection", async () => {
    const memory = createMemoryDatabaseBridge();
    const viewer = withViewerProjection(memory);
    const first = await viewer.openProjection!(projection);
    expect("openProjection" in first).toBe(false);
    for (const bridge of [viewer, first]) {
      expect(bridge.extensions?.formulas).toBeUndefined();
      expect(bridge.extensions?.history).toBeUndefined();
      expect(bridge.extensions?.conversions).toBeUndefined();
      await expect(bridge.createTable({ name: "No" }, ctx("create"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.renameTable("x", { name: "No" }, ctx("rename"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(
        bridge.createColumn("x", { column: { name: "No", type: "text", position: 0, nullable: true } }, ctx("column"))
      ).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.updateColumn("x", "c", {}, ctx("update"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.deleteColumn("x", "c", ctx("delete"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.restoreDeletedColumn("x", "c", ctx("restore"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.batchRows("x", { ops: [] }, ctx("batch"))).rejects.toMatchObject({ code: "forbidden" });
      await expect(bridge.undeleteRows("x", { rowIds: [] }, ctx("undelete"))).rejects.toMatchObject({
        code: "forbidden",
      });
    }
  });
});
