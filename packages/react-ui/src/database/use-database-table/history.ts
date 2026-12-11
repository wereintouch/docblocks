/**
 * The table's forward-only undo history (the per-(bridge, tableId) stacks):
 * a new operation pushes the inverse and clears the redo side; the undo /
 * the redo run the inverse / the forward over the bridge. The in-flight
 * guard: a re-entrant press over the same entry in flight stands no second
 * inverse / forward (the re-entrant call is dropped, not queued). The
 * identity stand: a relink (the bridge / the tableId change) over the
 * in-flight window re-stands the history (the stacks stand cleared) — the
 * post-await commit (the pop / the re-stack) must not carry the old entry
 * into the new table's history. A failed inverse / forward leaves its
 * entry on the stack (the retry stand).
 */
import { useCallback, useRef, useState } from "react";

import type { DatabaseBridge } from "../bridge";
import type { FinishHistoryBoundary, InverseOp, UndoRecorder } from "./models";

interface TableHistoryContext {
  bridge: DatabaseBridge;
  tableId: string;
  noteError: (operationError: unknown) => void;
  /** The error display's clear (the successful inverse / forward's stand). */
  clearError: () => void;
  refresh: () => void;
  clearPendingRow: () => void;
}

interface TableHistory {
  captureUndoRecorder(): UndoRecorder;
  beginHistoryBoundary(): FinishHistoryBoundary | undefined;
  undo(): Promise<void>;
  redo(): Promise<void>;
  reset(): void;
  canUndo: boolean;
  canRedo: boolean;
}

function useTableHistory({
  bridge,
  tableId,
  noteError,
  clearError,
  refresh,
  clearPendingRow,
}: TableHistoryContext): TableHistory {
  const [, setStackVersion] = useState(0); // a re-render trigger for canUndo / canRedo
  const undoStackRef = useRef<InverseOp[]>([]);
  const redoStackRef = useRef<InverseOp[]>([]);
  // Relinking drops the old stacks and gives the new session its own in-flight guard.
  const historyRef = useRef({ bridge, tableId, inFlight: false, pendingBoundaries: 0 });
  if (historyRef.current.bridge !== bridge || historyRef.current.tableId !== tableId) {
    historyRef.current = { bridge, tableId, inFlight: false, pendingBoundaries: 0 };
    undoStackRef.current = [];
    redoStackRef.current = [];
  }
  const session = historyRef.current;

  const isCurrentHistory = (opBridge: DatabaseBridge, opTableId: string) =>
    historyRef.current === session && session.bridge === opBridge && session.tableId === opTableId;

  const captureUndoRecorder = (): UndoRecorder => {
    const stack = undoStackRef.current;
    return (op, opBridge, opTableId) => {
      if (!isCurrentHistory(opBridge, opTableId) || undoStackRef.current !== stack) return;
      stack.push(op);
      // Replace the stack even if empty, so an in-flight undo cannot repopulate it.
      redoStackRef.current = [];
      setStackVersion((version) => version + 1);
    };
  };

  const beginHistoryBoundary = (): FinishHistoryBoundary | undefined => {
    if (historyRef.current !== session) return;
    session.pendingBoundaries++;
    setStackVersion((version) => version + 1);
    return (committed) => {
      if (historyRef.current !== session) return;
      session.pendingBoundaries--;
      if (committed) {
        // Replace both stacks so receipts from before the boundary cannot restore old entries.
        undoStackRef.current = [];
        redoStackRef.current = [];
      }
      setStackVersion((version) => version + 1);
    };
  };

  const undo = useCallback(async () => {
    if (historyRef.current !== session || session.inFlight || session.pendingBoundaries > 0) return;
    const ops = undoStackRef.current;
    const op = ops[ops.length - 1];
    if (op === undefined) return;
    clearPendingRow();
    const sameIdentity = () => historyRef.current === session;
    // A committed forward edit replaces the redo stack; an older undo cannot be redone over it.
    const redoStackAtCall = redoStackRef.current;
    session.inFlight = true;
    try {
      await op.inverse();
      if (!sameIdentity()) return;
      // An ordinary write may append entries, so remove by identity. A boundary replaces the stack.
      const index = undoStackRef.current === ops ? ops.lastIndexOf(op) : -1;
      if (index !== -1) {
        if (index === ops.length - 1) ops.pop();
        else ops.splice(index, 1);
        if (redoStackRef.current === redoStackAtCall) redoStackRef.current.push(op);
      }
      // The successful inverse clears the last-op's error display.
      clearError();
    } catch (operationError) {
      if (!sameIdentity()) return;
      // The failed entry STAYS on the stack (the retry stand): a failed
      // inverse never drops the operation.
      noteError(operationError);
    } finally {
      session.inFlight = false;
    }
    if (!sameIdentity()) return;
    setStackVersion((version) => version + 1);
    refresh();
  }, [session, noteError, clearError, refresh, clearPendingRow]);

  const redo = useCallback(async () => {
    if (historyRef.current !== session || session.inFlight || session.pendingBoundaries > 0) return;
    const ops = redoStackRef.current;
    const op = ops[ops.length - 1];
    if (op === undefined) return;
    clearPendingRow();
    const sameIdentity = () => historyRef.current === session;
    const undoStackAtCall = undoStackRef.current;
    const undoLengthAtCall = undoStackAtCall.length;
    session.inFlight = true;
    try {
      await op.forward();
      if (!sameIdentity()) return;
      const index = undoStackRef.current === undoStackAtCall ? ops.lastIndexOf(op) : -1;
      if (index !== -1) {
        if (index === ops.length - 1) ops.pop();
        else ops.splice(index, 1);
        // Reinsert below edits recorded while redo was in flight, unless a boundary replaced the stack.
        undoStackAtCall.splice(undoLengthAtCall, 0, op);
      }
      clearError();
    } catch (operationError) {
      if (!sameIdentity()) return;
      // The failed entry STAYS on the stack (the retry stand).
      noteError(operationError);
    } finally {
      session.inFlight = false;
    }
    if (!sameIdentity()) return;
    setStackVersion((version) => version + 1);
    refresh();
  }, [session, noteError, clearError, refresh, clearPendingRow]);

  const reset = () => {
    historyRef.current = { bridge, tableId, inFlight: false, pendingBoundaries: 0 };
    undoStackRef.current = [];
    redoStackRef.current = [];
    setStackVersion((version) => version + 1);
  };

  return {
    captureUndoRecorder,
    beginHistoryBoundary,
    undo,
    redo,
    reset,
    canUndo: session.pendingBoundaries === 0 && undoStackRef.current.length > 0,
    canRedo: session.pendingBoundaries === 0 && redoStackRef.current.length > 0,
  };
}

export { useTableHistory };
export type { TableHistory, TableHistoryContext };
