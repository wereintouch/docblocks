// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BridgeError, useDatabaseTable } from "../src";
import type { DatabaseBridge, SubscriptionObserver } from "../src";
import { ctx, deferred, namesOf, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

it.each([
  { outcome: "resolves", phase: "during the reset", settleBeforeSnapshot: true },
  { outcome: "rejects", phase: "during the reset", settleBeforeSnapshot: true },
  { outcome: "resolves", phase: "after the replacement snapshot", settleBeforeSnapshot: false },
  { outcome: "rejects", phase: "after the replacement snapshot", settleBeforeSnapshot: false },
] as const)(
  "preserves the permission-loss reset when a pending row update $outcome $phase",
  async ({ outcome, settleBeforeSnapshot }) => {
    const real = createMemoryDatabaseBridge();
    const {
      tableId,
      nameColumnId,
      rowIds: [firstRow],
    } = await seed(real);
    const other = await seed(real);
    const releaseWrite = deferred();
    const writeWaiting = deferred();
    const releaseRead = deferred();
    const readWaiting = deferred();
    const lateError = new BridgeError("timeout", "Row update timed out");
    let pauseNextRead = false;
    const subscriptions: { observer: SubscriptionObserver; afterSeq: number; closed: boolean }[] = [];
    const snapshotTable = vi.fn<DatabaseBridge["snapshotTable"]>(async (id, query) => {
      if (pauseNextRead) {
        pauseNextRead = false;
        readWaiting.release();
        await releaseRead.gate;
      }
      return real.snapshotTable(id, { ...query, limit: 1 });
    });
    const queryNextPage = vi.fn<DatabaseBridge["queryNextPage"]>(real.queryNextPage);
    const batchRows = vi.fn<DatabaseBridge["batchRows"]>(async (...args) => {
      // The bridge can commit a write before its receipt reaches the caller.
      const receipt = outcome === "resolves" ? await real.batchRows(...args) : null;
      writeWaiting.release();
      await releaseWrite.gate;
      if (receipt === null) throw lateError;
      return receipt;
    });
    const bridge: DatabaseBridge = {
      ...real,
      batchRows,
      snapshotTable,
      queryNextPage,
      subscribeTable: (id, input, observer) => {
        const subscription = { observer, afterSeq: input.afterSeq, closed: false };
        subscriptions.push(subscription);
        const { unsubscribe } = real.subscribeTable(id, input, observer);
        return {
          unsubscribe: () => {
            subscription.closed = true;
            unsubscribe();
          },
        };
      },
    };
    const { result } = renderHook(() => ({
      target: useDatabaseTable(bridge, tableId),
      other: useDatabaseTable(real, other.tableId),
    }));
    const names = () => namesOf(result.current.target.rows, nameColumnId);
    const updateFromPeer = (value: string) =>
      real.batchRows(tableId, { ops: [{ op: "update", rowId: firstRow!, cells: { [nameColumnId]: value } }] }, ctx());
    const expectResetGap = () => {
      expect(result.current.target).toMatchObject({
        phase: "loading",
        table: null,
        rows: [],
        pendingRow: null,
        nextCursor: null,
        error: null,
        errorCode: null,
        canUndo: false,
        canRedo: false,
      });
      expect(result.current.target.revisionOf(firstRow!)).toBeUndefined();
      expect(subscriptions.map(({ closed }) => closed)).toEqual([true]);
    };

    await waitFor(() => {
      expect(result.current.target.phase).toBe("ready");
      expect(result.current.other.phase).toBe("ready");
    });
    expect(names()).toEqual(["Alice"]);
    expect(result.current.target.revisionOf(firstRow!)).toBeDefined();
    expect(subscriptions.map(({ closed }) => closed)).toEqual([false]);

    let callerDone!: Promise<unknown>;
    try {
      await act(async () => {
        const pending = result.current.target.updateRow(firstRow!, { [nameColumnId]: "Pending edit" });
        callerDone = pending.catch((error: unknown) => error);
        await writeWaiting.gate;
      });
      expect(batchRows).toHaveBeenCalledTimes(1);
      expect(names()).toEqual(["Pending edit"]);
      const cursorAtReset = result.current.target.nextCursor;
      expect(cursorAtReset).not.toBeNull();
      pauseNextRead = true;
      await act(async () => {
        subscriptions[0]!.observer.reset({ code: "permission_lost" });
        await readWaiting.gate;
      });
      expectResetGap();

      await act(async () => {
        await result.current.other.updateRow(other.rowIds[0]!, { [other.nameColumnId]: "Independent edit" });
      });
      expect(namesOf(result.current.other.rows, other.nameColumnId)).toEqual(["Independent edit", "Bob"]);
      expect(result.current.other.canUndo).toBe(true);
      expectResetGap();

      const settleWrite = async () => {
        const readsBefore = snapshotTable.mock.calls.length;
        await act(async () => {
          releaseWrite.release();
          const callerResult = await callerDone;
          expect(callerResult).toBe(outcome === "resolves" ? undefined : lateError);
        });
        expect(snapshotTable).toHaveBeenCalledTimes(readsBefore);
        expect(batchRows).toHaveBeenCalledTimes(1);
        expect(result.current.other.canUndo).toBe(true);
      };
      if (settleBeforeSnapshot) {
        await settleWrite();
        expectResetGap();
      }

      await updateFromPeer("Replacement value");
      const { page: baseline } = await real.snapshotTable(tableId, { limit: 1 });
      expect(baseline.nextCursor).not.toBeNull();
      expect(baseline.nextCursor).not.toBe(cursorAtReset);
      await act(async () => releaseRead.release());
      await waitFor(() => expect(result.current.target.phase).toBe("ready"));
      if (!settleBeforeSnapshot) await settleWrite();

      expect(names()).toEqual(["Replacement value"]);
      expect(result.current.target).toMatchObject({
        nextCursor: baseline.nextCursor,
        pendingRow: null,
        error: null,
        errorCode: null,
        canUndo: false,
        canRedo: false,
      });
      expect(result.current.target.revisionOf(firstRow!)).toBe(baseline.rows[0]!.revision);
      expect(subscriptions.map(({ closed }) => closed)).toEqual([true, false]);
      expect(subscriptions[1]!.afterSeq).toBe(baseline.asOfSeq);
      expect(subscriptions[1]!.afterSeq).toBeGreaterThan(subscriptions[0]!.afterSeq);

      await act(async () => result.current.target.loadMore());
      expect(queryNextPage).toHaveBeenCalledTimes(1);
      expect(queryNextPage).toHaveBeenCalledWith(tableId, {
        cursor: baseline.nextCursor,
        asOfSeq: baseline.asOfSeq,
        queryFingerprint: baseline.queryFingerprint,
      });
      expect(names()).toEqual(["Replacement value", "Bob"]);
      expect(result.current.target.nextCursor).toBeNull();
      await act(async () => {
        await updateFromPeer("Live stream edit");
      });
      await waitFor(() => expect(names()[0]).toBe("Live stream edit"));
      expect(subscriptions.map(({ closed }) => closed)).toEqual([true, false]);
    } finally {
      releaseWrite.release();
      releaseRead.release();
    }
  }
);
