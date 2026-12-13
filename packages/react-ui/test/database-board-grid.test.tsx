// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, deferred, seed } from "./database-stream-recovery.helpers";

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

it("uses the receipt as the baseline when a queued edit restores the original value", async () => {
  const { tableId, exact } = await setup();
  const { batchRows } = exact;
  const { gate, release } = deferred();
  const writes = vi.spyOn(exact, "batchRows").mockImplementationOnce(async (...args) => {
    await gate;
    return batchRows(...args);
  });
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  fireEvent.click(slots("board-card")[0]!);
  fireEvent.click(screen.getByRole("button", { name: /Name: Alice/ }));
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "Temporary" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(writes).toHaveBeenCalledOnce());
  fireEvent.change(input, { target: { value: "Alice" } });
  fireEvent.blur(input);
  await act(async () => release());
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(slots("board-card")[0]?.textContent).toBe("Alice"));
  fireEvent.click(slots("database-undo")[0]!);
  await waitFor(() => expect(slots("board-card")[0]?.textContent).toBe("Temporary"));
});

it("retains loaded cards across tab and window visibility changes without another read", async () => {
  const { tableId, exact, board } = await setup();
  const snapshot = vi.spyOn(board, "snapshotBoard");
  const read = vi.spyOn(board, "readLane");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  const initial = [snapshot.mock.calls.length, read.mock.calls.length];
  fireEvent.click(slots("board-grid")[0]!);
  await waitFor(() => expect(slots("database-grid")).toHaveLength(1));
  fireEvent.click(slots("board-kanban")[0]!);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  visibility.mockRestore();
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  expect([snapshot.mock.calls.length, read.mock.calls.length]).toEqual(initial);
});

it("previews a move before the receipt and rolls back a rejected write", async () => {
  const { tableId, exact, board } = await setup();
  let reject!: (reason: Error) => void;
  const move = vi.spyOn(board, "moveCard").mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      })
  );
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  fireEvent.click(slots("board-move")[0]!);
  fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
  await waitFor(() => expect(move).toHaveBeenCalledOnce());
  expect(slots("board-card").map((card) => card.textContent)).toEqual(["Bob"]);
  expect(slots("board-count")[0]?.textContent).toBe("1");
  expect(slots("board-move")[0]?.disabled).toBe(true);
  expect(slots("board-add")[0]?.disabled).toBe(true);
  await act(async () => reject(new Error("Offline")));
  await waitFor(() => expect(slots("board-card").map((card) => card.textContent)).toEqual(["Alice", "Bob"]));
  expect(slots("board-count")[0]?.textContent).toBe("2");
  expect(slots("database-undo")[0]?.disabled).toBe(true);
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

it("moves using the board snapshot when direct catalog reads are denied", async () => {
  const { tableId, exact, board } = await setup();
  const { snapshotTable } = exact;
  const denied = vi.fn();
  exact.snapshotTable = async (id, query) => {
    if (id === tableId) return snapshotTable(id, query);
    denied(id);
    throw { code: "not_found", message: "Table not found." };
  };
  const move = vi.spyOn(board, "moveCard");
  render(<DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  expect(denied).toHaveBeenCalled();
  fireEvent.click(slots("board-move")[0]!);
  fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
  await waitFor(() => expect(slots("board-card")).toHaveLength(1));
  expect(move).toHaveBeenCalledOnce();
});

it.each([true, false])("rechecks the edit grant before a delayed move (retained: %s)", async (retained) => {
  const { tableId, exact, board } = await setup();
  const { resolveRowDisplay } = exact;
  let releaseCatalog!: () => void;
  const catalog = new Promise<void>((resolve) => {
    releaseCatalog = resolve;
  });
  exact.resolveRowDisplay = async (...args) => {
    const value = await resolveRowDisplay(...args);
    await catalog;
    return value;
  };
  const move = vi.spyOn(board, "moveCard");
  const grid = (editData: boolean) => (
    <DatabaseTable bridge={exact} projection={offer} tableId={tableId} grants={{ ...grants, editData }} />
  );
  const { rerender } = render(grid(true));
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  const { snapshotBoard } = board;
  let releaseCheck!: () => void;
  const checking = new Promise<void>((resolve) => {
    releaseCheck = resolve;
  });
  const verify = vi.spyOn(board, "snapshotBoard").mockImplementationOnce(async (...params) => {
    const snapshot = await snapshotBoard(...params);
    await checking;
    return snapshot;
  });
  fireEvent.click(slots("board-move")[0]!);
  await act(async () => releaseCatalog());
  await waitFor(() => expect(verify).toHaveBeenCalledOnce());
  fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
  expect(move).not.toHaveBeenCalled();
  if (!retained) {
    rerender(grid(false));
    expect(slots("board-move")).toHaveLength(0);
    rerender(grid(true));
  }
  await act(async () => releaseCheck());
  await waitFor(() => expect(slots("board-card")).toHaveLength(retained ? 1 : 2));
  expect(move).toHaveBeenCalledTimes(retained ? 1 : 0);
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
