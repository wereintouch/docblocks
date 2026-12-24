// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useBoardLanes } from "../src/database/board/use-board-lanes";
import type { BoardExtension, BoardSnapshot, PageSnapshot } from "../src/database/bridge";
import { BridgeError } from "../src/database/bridge";

const snapshot = (seq: number): BoardSnapshot => ({
  asOfSeq: seq,
  queryFingerprint: `f${seq}`,
  lanes: [{ key: null, label: "Empty", count: 1 }],
});
const page = (seq: number): PageSnapshot => ({
  rows: [{ id: `${seq}`, revision: "1", orderKey: 0, cells: {} }],
  nextCursor: null,
  asOfSeq: seq,
  queryFingerprint: `f${seq}`,
  schemaRevision: "1",
  semantics: { semanticsVersion: "1", collation: "", timezone: "UTC", nullOrdering: "last", operatorsByColumnType: {} },
});
afterEach(cleanup);

it("ignores stale requests and callbacks when the version changes", async () => {
  let resolve: (value: BoardSnapshot) => void = () => undefined;
  const old = new Promise<BoardSnapshot>((done) => {
    resolve = done;
  });
  const extension: BoardExtension = {
    snapshotBoard: vi.fn().mockReturnValueOnce(old).mockResolvedValue(snapshot(2)),
    readLane: vi.fn(async () => page(2)),
    moveCard: vi.fn(),
  };
  const onRevoke = vi.fn();
  const { result, rerender } = renderHook(
    ({ version }) =>
      useBoardLanes({ extension, tableId: "t", query: { groupColumnId: "g" }, version, visible: [null], onRevoke }),
    { initialProps: { version: 0 } }
  );
  const staleRefresh = result.current.refresh;
  rerender({ version: 1 });
  await waitFor(() => expect(result.current.lanes.get(null)?.rows[0]?.id).toBe("2"));
  act(() => {
    resolve(snapshot(1));
    staleRefresh();
  });
  await act(async () => {
    await old;
  });
  expect(result.current.snapshot?.asOfSeq).toBe(2);
  expect(extension.snapshotBoard).toHaveBeenCalledTimes(2);
});

it("clears data and stops reads after access is revoked", async () => {
  const extension: BoardExtension = {
    snapshotBoard: vi.fn(async () => snapshot(1)),
    readLane: vi.fn().mockResolvedValueOnce(page(1)),
    moveCard: vi.fn(),
  };
  const onRevoke = vi.fn();
  const { result, rerender } = renderHook(
    ({ version }) =>
      useBoardLanes({ extension, tableId: "t", query: { groupColumnId: "g" }, version, visible: [null], onRevoke }),
    { initialProps: { version: 0 } }
  );
  await waitFor(() => expect(result.current.lanes.get(null)?.rows).toHaveLength(1));
  vi.mocked(extension.snapshotBoard).mockRejectedValueOnce(new BridgeError("forbidden", "Denied"));
  rerender({ version: 1 });
  await waitFor(() => expect(onRevoke).toHaveBeenCalledTimes(1));
  expect(result.current.snapshot).toBeUndefined();
  expect(result.current.lanes.size).toBe(0);
  rerender({ version: 2 });
  await act(async () => {});
  expect(extension.snapshotBoard).toHaveBeenCalledTimes(2);
});

it.each([
  ["new fingerprint", { ...snapshot(1), queryFingerprint: "changed" }],
  ["new head", { ...snapshot(1), asOfSeq: 2 }],
  ["renamed lane", { ...snapshot(1), lanes: [{ key: null, label: "Renamed", count: 1 }] }],
] as const)("replaces stale cards on catalog refresh with a %s", async (_, next) => {
  const extension: BoardExtension = {
    snapshotBoard: vi.fn().mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(next),
    readLane: vi
      .fn()
      .mockResolvedValueOnce(page(1))
      .mockResolvedValueOnce({
        ...page(2),
        asOfSeq: next.asOfSeq,
        queryFingerprint: next.queryFingerprint,
      }),
    moveCard: vi.fn(),
  };
  const { result, rerender } = renderHook(
    (catalogVersion) =>
      useBoardLanes({
        extension,
        tableId: "t",
        query: { groupColumnId: "g" },
        version: 1,
        catalogVersion,
        visible: [null],
        onRevoke: vi.fn(),
      }),
    { initialProps: "old" }
  );
  await waitFor(() => expect(result.current.lanes.get(null)?.rows[0]?.id).toBe("1"));
  rerender("new");
  await waitFor(() => expect(result.current.lanes.get(null)?.rows[0]?.id).toBe("2"));
  expect(result.current.snapshot).toEqual(next);
});

it("requires a fresh confirmation even when catalog contents revert during a pending check", async () => {
  let release!: (value: BoardSnapshot) => void;
  const delayed = new Promise<BoardSnapshot>((resolve) => {
    release = resolve;
  });
  const extension: BoardExtension = {
    snapshotBoard: vi.fn().mockResolvedValueOnce(snapshot(1)).mockReturnValue(delayed),
    readLane: vi.fn(async () => page(1)),
    moveCard: vi.fn(),
  };
  const { result, rerender } = renderHook(
    (catalogVersion) =>
      useBoardLanes({
        extension,
        tableId: "t",
        query: { groupColumnId: "g" },
        version: 1,
        catalogVersion,
        visible: [null],
        onRevoke: vi.fn(),
      }),
    { initialProps: "original" }
  );
  await waitFor(() => expect(result.current.lanes.get(null)?.rows).toHaveLength(1));
  const initial = result.current.snapshot;
  rerender("changed");
  rerender("original");
  expect(result.current.checking).toBe(true);
  await act(async () => release(snapshot(1)));
  expect(result.current.checking).toBe(false);
  expect(result.current.snapshot).toBe(initial);
  expect(extension.readLane).toHaveBeenCalledOnce();
});

it("discards a hidden lane response and rejects mismatched page heads", async () => {
  let resolve: (value: PageSnapshot) => void = () => undefined;
  const pending = new Promise<PageSnapshot>((done) => {
    resolve = done;
  });
  const extension: BoardExtension = {
    snapshotBoard: vi.fn(async () => snapshot(1)),
    readLane: vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(page(2)),
    moveCard: vi.fn(),
  };
  const { result, rerender } = renderHook(
    ({ visible }) =>
      useBoardLanes({ extension, tableId: "t", query: { groupColumnId: "g" }, version: 0, visible, onRevoke: vi.fn() }),
    { initialProps: { visible: [null] as (string | null)[] } }
  );
  await waitFor(() => expect(extension.readLane).toHaveBeenCalledTimes(1));
  rerender({ visible: [] });
  act(() => resolve(page(1)));
  await act(async () => {
    await pending;
  });
  expect(result.current.lanes.size).toBe(0);
  rerender({ visible: [null] });
  await waitFor(() => expect(result.current.lanes.get(null)?.error).toBe("Board page does not match the snapshot."));
  expect(result.current.lanes.get(null)?.rows).toEqual([]);
});

it("bounds cursor recovery even when a sibling lane succeeds on every refresh", async () => {
  let seq = 0;
  const extension: BoardExtension = {
    snapshotBoard: vi.fn(async () => {
      if (++seq > 2) throw new Error("Unbounded recovery");
      return { ...snapshot(seq), lanes: [{ key: "a", label: "A", count: 1 }, ...snapshot(seq).lanes] };
    }),
    readLane: vi.fn(async (_table, input) => {
      if (input.key === null) throw new BridgeError("cursor_expired", "Expired");
      return page(input.asOfSeq);
    }),
    moveCard: vi.fn(),
  };
  const { result } = renderHook(() =>
    useBoardLanes({
      extension,
      tableId: "t",
      query: { groupColumnId: "g" },
      version: 0,
      visible: ["a", null],
      onRevoke: vi.fn(),
    })
  );
  await waitFor(() => expect(result.current.lanes.get(null)?.error ?? result.current.error).toBeDefined());
  expect(extension.snapshotBoard).toHaveBeenCalledTimes(2);
  expect(result.current.lanes.get("a")?.rows[0]?.id).toBe("2");
});

it("rebaselines an expired lane cursor without combining heads", async () => {
  let seq = 0;
  const extension: BoardExtension = {
    snapshotBoard: vi.fn(async () => snapshot(++seq)),
    readLane: vi
      .fn()
      .mockRejectedValueOnce(new BridgeError("cursor_expired", "Expired"))
      .mockImplementation(async (_table, input) => page(input.asOfSeq)),
    moveCard: vi.fn(),
  };
  const { result } = renderHook(() =>
    useBoardLanes({
      extension,
      tableId: "t",
      query: { groupColumnId: "g" },
      version: 0,
      visible: [null],
      onRevoke: vi.fn(),
    })
  );
  await waitFor(() => expect(result.current.lanes.get(null)?.rows[0]?.id).toBe("2"));
  expect(result.current.snapshot?.asOfSeq).toBe(2);
  expect(extension.snapshotBoard).toHaveBeenCalledTimes(2);
});
