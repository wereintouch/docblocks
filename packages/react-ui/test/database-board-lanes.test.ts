// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useBoardLanes } from "../src/database/board/use-board-lanes";
import type { BoardExtension, PageSnapshot } from "../src/database/bridge";

const page = (seq: number, cursor: string | null): PageSnapshot => ({
  rows: Array.from({ length: cursor ? 2 : 10 }, (_, i) => ({
    id: `${cursor ?? "first"}-${i}`,
    orderKey: i,
    revision: "1",
    cells: {},
  })),
  nextCursor: cursor ? null : "next",
  asOfSeq: seq,
  schemaRevision: "1",
  queryFingerprint: `fp${seq}`,
  semantics: { semanticsVersion: "1", collation: "", timezone: "UTC", nullOrdering: "last", operatorsByColumnType: {} },
});
afterEach(cleanup);

it("retries a failed restoration from its committed cursor and accepts a shorter lane", async () => {
  const readLane = vi
    .fn<BoardExtension["readLane"]>()
    .mockResolvedValueOnce(page(1, null))
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(page(1, null))
    .mockResolvedValueOnce({ ...page(1, "next"), rows: page(1, "next").rows.slice(0, 1) });
  const extension: BoardExtension = {
    snapshotBoard: async () => ({ asOfSeq: 1, queryFingerprint: "fp1", lanes: [{ key: "a", label: "A", count: 11 }] }),
    readLane,
    moveCard: vi.fn(),
  };
  const { result } = renderHook(() =>
    useBoardLanes({
      extension,
      tableId: "t",
      query: { groupColumnId: "g" },
      version: 1,
      visible: ["a"],
      previousDepths: new Map([["a", 12]]),
      onRevoke: vi.fn(),
    })
  );
  await waitFor(() => expect(result.current.lanes.get("a")?.error).toBeDefined());
  expect(result.current.lanes.get("a")?.rows).toEqual([]);
  act(() => result.current.loadMore("a"));
  await waitFor(() => expect(result.current.lanes.get("a")?.rows).toHaveLength(11));
  expect(result.current.lanes.get("a")?.more).toBe(false);
  expect(readLane.mock.calls.map(([, input]) => input.cursor)).toEqual([null, "next", null, "next"]);
});

it("reports a non-advancing board cursor as a local diagnostic", async () => {
  const extension: BoardExtension = {
    snapshotBoard: async () => ({ asOfSeq: 1, queryFingerprint: "fp1", lanes: [{ key: "a", label: "A", count: 1 }] }),
    readLane: async () => ({ ...page(1, null), rows: [], nextCursor: "next" }),
    moveCard: vi.fn(),
  };
  const { result } = renderHook(() =>
    useBoardLanes({
      extension,
      tableId: "t",
      query: { groupColumnId: "g" },
      version: 1,
      visible: ["a"],
      onRevoke: vi.fn(),
    })
  );
  await waitFor(() => expect(result.current.lanes.get("a")?.error).toBe("Board cursor did not advance."));
});

it("reads visible lanes independently and preserves depth across stream versions", async () => {
  let seq = 1;
  const extension: BoardExtension = {
    snapshotBoard: vi.fn(async () => ({
      asOfSeq: seq,
      queryFingerprint: `fp${seq}`,
      lanes: [
        { key: "a", label: "A", count: 12 },
        { key: "b", label: "B", count: 12 },
      ],
    })),
    readLane: vi.fn(async (_table, input) => page(input.asOfSeq, input.cursor)),
    moveCard: vi.fn(),
  };
  const onRevoke = vi.fn();
  const { result, rerender } = renderHook(
    ({ version, visible }) =>
      useBoardLanes({ extension, tableId: "t", query: { groupColumnId: "g" }, version, visible, onRevoke }),
    { initialProps: { version: 0, visible: ["a"] } }
  );
  await waitFor(() => expect(result.current.lanes.get("a")?.rows).toHaveLength(10));
  expect(vi.mocked(extension.readLane).mock.calls.every(([, input]) => input.key === "a")).toBe(true);
  act(() => result.current.loadMore("a"));
  await waitFor(() => expect(result.current.lanes.get("a")?.rows).toHaveLength(12));
  seq = 2;
  rerender({ version: 1, visible: ["a"] });
  await waitFor(() => expect(result.current.snapshot?.asOfSeq).toBe(2));
  await waitFor(() => expect(result.current.lanes.get("a")?.rows).toHaveLength(12));
  expect(vi.mocked(extension.readLane).mock.calls.filter(([, input]) => input.asOfSeq === 2)).toHaveLength(2);
});
