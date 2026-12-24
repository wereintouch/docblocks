// @vitest-environment jsdom
import {
  type MemoryBridgeOptions,
  createMemoryDatabaseBridge,
  withFormulaProjection,
  withViewerProjection,
} from "@playground/memory-bridge";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { ctx, flush, seed } from "./database-stream-recovery.helpers";

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const grants = { read: true, editData: false, saveCommonView: false, managePersonalViews: true };
const slots = (key: string) => document.querySelectorAll(`[data-slot='docblocks/${key}']`);

afterEach(cleanup);

it("shares a read-only published feed, updates both boards, then revokes both without a document write", async () => {
  const source = vi.fn<NonNullable<MemoryBridgeOptions["onSubscribe"]>>();
  const memory = createMemoryDatabaseBridge({ onSubscribe: source });
  const { tableId, nameColumnId, rowIds } = await seed(memory);
  const { result: status } = await memory.createColumn(
    tableId,
    {
      column: { name: "Status", type: "text", position: 1, nullable: true, reference: { kind: "enum", many: false } },
      enumOptions: [{ name: "Ready" }],
    },
    ctx()
  );
  const editor = await withFormulaProjection(memory, true).openProjection!(offer);
  const views = editor.extensions!.views!;
  const { common } = await views.listViews(tableId);
  const config = {
    ...common.config,
    kind: "kanban" as const,
    board: { ...common.config.board, groupColumnId: status.id, titleColumnId: nameColumnId, laneOrder: [null] },
  };
  await views.saveView(tableId, common.id, { name: common.name, config, expectedRevision: common.revision }, ctx());
  await views.createView(tableId, { name: "Editor only", config }, ctx());
  const viewer = withViewerProjection(memory);
  const edits = vi.spyOn(memory, "batchRows");
  const open = viewer.openProjection!;
  const exactEdits = vi.fn();
  vi.spyOn(viewer, "openProjection").mockImplementation(async (projection) => {
    const handle = await open(projection);
    return {
      ...handle,
      batchRows: (...args) => {
        exactEdits(...args);
        return handle.batchRows(...args);
      },
    };
  });
  const snapshot = createDoc();
  snapshot.insertBlock("database", { tableId });
  snapshot.insertBlock("database", { tableId });
  const before = snapshot.toJSON();
  render(
    <EditorProvider doc={snapshot} databaseBridge={viewer} accessLevel="viewer" databaseTableGrants={() => grants}>
      <Editor />
    </EditorProvider>
  );
  await waitFor(() => expect(slots("board-card")).toHaveLength(4));
  const feeds = () => source.mock.calls.filter(([id]) => id === tableId);
  expect(feeds()).toHaveLength(1);
  expect(screen.queryByText("Editor only")).toBeNull();
  for (const control of [
    "database-view-save",
    "database-view-select",
    "database-view-copy",
    "database-filter",
    "database-sort",
    "board-settings",
    "board-kanban",
  ]) {
    expect(slots(control), control).toHaveLength(0);
  }
  expect(slots("board-add")).toHaveLength(0);
  expect(slots("board-move")).toHaveLength(0);
  expect(slots("database-undo")).toHaveLength(0);
  expect(edits).not.toHaveBeenCalled();
  expect(exactEdits).not.toHaveBeenCalled();
  const update = async (name: string) => {
    await editor.batchRows(
      tableId,
      { ops: [{ op: "update", rowId: rowIds[0]!, cells: { [nameColumnId]: name } }] },
      ctx()
    );
  };
  await act(async () => update("Live change"));
  await waitFor(() => expect(screen.getAllByText("Live change")).toHaveLength(2));
  const physical = feeds()[0]![2];
  act(() => physical.reset({ code: "permission_lost" }));
  await waitFor(() => expect(slots("database-broken")).toHaveLength(2));
  await act(async () => update("After revoke"));
  act(() => physical.status("connecting"));
  await flush();
  expect(slots("board-card")).toHaveLength(0);
  expect(slots("database-view-select")).toHaveLength(0);
  expect(screen.queryByText("Live change")).toBeNull();
  expect(screen.queryByText("After revoke")).toBeNull();
  expect(feeds()).toHaveLength(1);
  expect(snapshot.toJSON()).toEqual(before);
});
