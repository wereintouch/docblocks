import * as Y from "yjs";

import { undoWithParagraphs } from "./history-paragraph";
import { trackRemovedText } from "./history-text";
import { localOriginOf } from "./layout";

/** One manager per document tracks local transactions as distinct undo steps. */

const managers = new WeakMap<Y.Doc, Y.UndoManager>();
const pendingRestores = new WeakMap<Y.UndoManager, Array<() => void>>();

function afterHistoryTransaction(manager: Y.UndoManager, restore: () => void): void {
  const pending = pendingRestores.get(manager);
  if (pending) pending.push(restore);
  else restore();
}

/** The stackItem.meta flag of a step whose only data is the meta.updatedAt stamp (the explicit empty batch). */
const stampOnly = Symbol("docblocks:history-stamp-only");

/** A stack step (the undo/redo manager's internal step shape). */
type StackStep = Y.UndoManager["undoStack"][number];

/** Whether a step's only data is the meta.updatedAt stamp (the explicit empty batch). */
function isStampOnlyStep(step: StackStep): boolean {
  return step.meta.get(stampOnly) === true;
}

/**
 * Whether the transaction's only data change is the meta.updatedAt stamp:
 * exactly one changed type (the meta map) with exactly that key.
 */
function isStampOnlyChange(meta: Y.Map<unknown>, changed: Map<object, Array<object>>): boolean {
  if (changed.size !== 1) return false;
  const [type, events] = [...changed.entries()][0]!;
  if (type !== meta) return false;
  for (const event of events) {
    const keys = (event as Y.YMapEvent<unknown>).keysChanged;
    if (keys.size !== 1 || !keys.has("updatedAt")) return false;
  }
  return true;
}

/** Stamp the inverse in the same update and restore selections after transaction observers. */
function inverseTransact(
  ydoc: Y.Doc,
  manager: Y.UndoManager,
  inverse: "undo" | "redo",
  standStamp: (step: StackStep) => boolean
): void {
  const undoing = inverse === "undo";
  const prevUndoing = manager.undoing;
  const prevRedoing = manager.redoing;
  manager.undoing = undoing;
  manager.redoing = !undoing;
  const previous = pendingRestores.get(manager);
  const restores: Array<() => void> = [];
  pendingRestores.set(manager, restores);
  try {
    ydoc.transact((transaction) => {
      const step = undoing ? undoWithParagraphs(transaction, manager) : manager.redo();
      // The pop resets its flag on return; re-stand it for the transaction's
      // cleanup (the manager's capture handler runs after the fns).
      manager.undoing = undoing;
      manager.redoing = !undoing;
      // A null pop (stale steps the peer already converged past) performs no
      // change: no stamp, no capture, no wire update.
      if (step !== null && standStamp(step)) {
        ydoc.getMap("meta").set("updatedAt", new Date().toISOString());
      }
    }, manager);
  } finally {
    manager.undoing = prevUndoing;
    manager.redoing = prevRedoing;
    if (previous) pendingRestores.set(manager, previous);
    else pendingRestores.delete(manager);
  }
  for (const restore of restores) restore();
}

/** Undo the last local edit; a safe no-op when there is nothing to undo. Every performed inverse stands its own fresh stamp. */
function undoDoc(ydoc: Y.Doc): void {
  const manager = undoManagerOf(ydoc);
  if (!manager.canUndo()) return;
  inverseTransact(ydoc, manager, "undo", () => true);
}

/** Redo the last undone local edit; a safe no-op when the stack is empty. Every performed inverse stands its own fresh stamp. */
function redoDoc(ydoc: Y.Doc): void {
  const manager = undoManagerOf(ydoc);
  if (!manager.canRedo()) return;
  inverseTransact(ydoc, manager, "redo", () => true);
}

/**
 * The failed-batch rollback inverse (the transact's catch): a data step stands
 * the rollback's own stamp; a stamp-only step (the failed empty batch) stands
 * none — its inverse restores the pre-batch stand.
 */
function rollbackUndoDoc(ydoc: Y.Doc): void {
  const manager = undoManagerOf(ydoc);
  inverseTransact(ydoc, manager, "undo", (step) => !isStampOnlyStep(step));
}

function createManager(ydoc: Y.Doc): Y.UndoManager {
  const meta = ydoc.getMap("meta");
  const manager = new Y.UndoManager(ydoc, {
    // A Set, not an array: the manager registers itself in the set.
    trackedOrigins: new Set([localOriginOf(ydoc)]),
    captureTimeout: 0,
    // An empty transaction (a stale step the peer already converged past)
    // stands no step.
    captureTransaction: (transaction) => transaction.changedParentTypes.size > 0,
  });
  // Tag a stamp-only step (the explicit empty batch) on itself at capture,
  // from the transaction's changed types: the rollback inverse reads the tag.
  manager.on("stack-item-added", (event) => {
    if (isStampOnlyChange(meta, event.changedParentTypes)) {
      event.stackItem.meta.set(stampOnly, true);
    }
  });
  trackRemovedText(ydoc, manager);
  managers.set(ydoc, manager);
  return manager;
}

/** The UndoManager of a doc (created on first access). */
function undoManagerOf(ydoc: Y.Doc): Y.UndoManager {
  let manager = managers.get(ydoc);
  if (manager === undefined) {
    manager = createManager(ydoc);
  }
  return manager;
}

export { afterHistoryTransaction, redoDoc, rollbackUndoDoc, undoDoc, undoManagerOf };
