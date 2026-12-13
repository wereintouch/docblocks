// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, seed } from "./database-stream-recovery.helpers";

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };
const slots = (key: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-slot='docblocks/${key}']`));
async function setup() {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seed(bridge);
  const column = (
    await bridge.createColumn(
      tableId,
      {
        column: { name: "Status", type: "text", nullable: true, position: 1, reference: { kind: "enum", many: false } },
        enumOptions: [{ name: "Ready" }, { name: "Done" }],
      },
      ctx()
    )
  ).result;
  const exact = await bridge.openProjection!(offer);
  const views = exact.extensions!.views!;
  const board = exact.extensions!.board!;
  const { common } = await views.listViews(tableId);
  const config = {
    ...common.config,
    kind: "kanban" as const,
    board: { ...common.config.board, groupColumnId: column.id, titleColumnId: nameColumnId, laneOrder: [null] },
  };
  await views.saveView(tableId, common.id, { name: common.name, config, expectedRevision: common.revision }, ctx());
  return { tableId, exact, views, board, config };
}
afterEach(cleanup);

it("reads the visible lane with full counts, and keeps personal layout available without data editing", async () => {
  const { tableId, exact, board, views, config } = await setup();
  const read = vi.spyOn(board, "readLane");
  const change = vi.fn();
  render(
    <DatabaseTable
      bridge={exact}
      projection={offer}
      tableId={tableId}
      grants={{ ...grants, editData: false, saveCommonView: false }}
      onViewChange={change}
    />
  );
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  expect(slots("board-lane")).toHaveLength(3);
  expect(slots("board-card")[0]?.textContent).toContain("Alice");
  expect(read.mock.calls.map(([, input]) => input.key)).toEqual([null]);
  expect(slots("board-add")).toHaveLength(0);
  expect(slots("database-grid")).toHaveLength(0);
  expect(slots("database-undo")).toHaveLength(0);
  fireEvent.click(slots("board-grid")[0]!);
  await waitFor(() => expect(slots("database-grid")).toHaveLength(1));
  expect((await views.listViews(tableId)).common.config).toEqual(config);
  expect(slots("database-view-dirty")).toHaveLength(1);
  expect(change).not.toHaveBeenCalled();
});

it("moves a card to an empty lane as one reversible operation and creates in the target lane", async () => {
  const { tableId, exact, board } = await setup();
  const move = vi.spyOn(board, "moveCard");
  const create = vi.spyOn(exact, "batchRows");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  fireEvent.click(slots("board-move")[0]!);
  fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
  await waitFor(() => expect(slots("board-card")).toHaveLength(1));
  expect(move.mock.calls[0]?.[1].placement).toEqual({ mode: "emptyLane" });
  expect(create).not.toHaveBeenCalled();
  await waitFor(() => expect(slots("database-undo")[0]?.disabled).toBe(false));
  fireEvent.click(slots("database-undo")[0]!);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  expect(slots("database-undo")[0]?.disabled).toBe(true);
  fireEvent.click(slots("board-add")[0]!);
  await waitFor(() => expect(slots("board-card")).toHaveLength(3));
  expect(create.mock.calls[0]?.[1].ops[0]).toMatchObject({ op: "create" });
});

it("sends exact operands for a legacy numeric filter, without rewriting the saved view", async () => {
  const { tableId, exact, board, views } = await setup();
  const { result } = await exact.createColumn(
    tableId,
    { column: { name: "Score", type: "integer", position: 2, nullable: true } },
    ctx()
  );
  const { common } = await views.listViews(tableId);
  const filter = { logic: "and" as const, conditions: [{ columnId: result.id, op: "is" as const, value: 1 }] };
  vi.spyOn(views, "listViews").mockResolvedValue({
    common: { ...common, config: { ...common.config, filter } },
    personal: [],
    lastPersonalOrCommonId: common.id,
  });
  const snapshot = vi.spyOn(board, "snapshotBoard");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(snapshot.mock.calls.at(-1)?.[1].filter?.conditions[0]?.value).toBe("1"));
  expect(filter.conditions[0]?.value).toBe(1);
});

it("offers Undo when a filtered move advances to a nonconsecutive table sequence", async () => {
  const { tableId, exact, views, config, board } = await setup();
  const { snapshotBoard, readLane, moveCard } = board;
  board.snapshotBoard = async (...args) => {
    const snapshot = await snapshotBoard(...args);
    return { ...snapshot, asOfSeq: snapshot.asOfSeq * 2 };
  };
  board.readLane = async (id, input) => {
    const page = await readLane(id, { ...input, asOfSeq: input.asOfSeq / 2 });
    return { ...page, asOfSeq: page.asOfSeq * 2 };
  };
  board.moveCard = async (id, input, context) => {
    const receipt = await moveCard(id, { ...input, asOfSeq: input.asOfSeq / 2 }, context);
    return { ...receipt, committedSeq: receipt.committedSeq * 2 };
  };
  const { common } = await views.listViews(tableId);
  const filter = {
    logic: "and" as const,
    conditions: [{ columnId: config.board.groupColumnId!, op: "empty" as const }],
  };
  await views.saveView(
    tableId,
    common.id,
    { name: common.name, expectedRevision: common.revision, config: { ...config, filter } },
    ctx()
  );
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  fireEvent.click(slots("board-move")[0]!);
  fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
  await waitFor(() => expect(slots("board-undo")).toHaveLength(1));
  expect(slots("board-card")).toHaveLength(1);
  fireEvent.click(slots("board-undo")[0]!);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  expect(slots("board-notice")).toHaveLength(0);
});

it("terminates the table subscription if access is revoked during a lane read", async () => {
  const { tableId, exact, board } = await setup();
  const subscribe = exact.subscribeTable;
  const closed = vi.fn();
  exact.subscribeTable = (id, args, current) => {
    const handle = subscribe(id, args, current);
    return {
      unsubscribe() {
        if (id === tableId) closed();
        handle.unsubscribe();
      },
    };
  };
  vi.spyOn(board, "readLane").mockRejectedValue({ code: "forbidden", message: "Revoked" });
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("database-broken")).toHaveLength(1));
  expect(closed).toHaveBeenCalledOnce();
  expect(slots("board-lane")).toHaveLength(0);
  expect(slots("database-view-select")).toHaveLength(0);
});
