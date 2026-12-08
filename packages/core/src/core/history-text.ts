import * as Y from "yjs";

type StackItem = Y.UndoManager["undoStack"][number];
type DeleteSet = Y.Transaction["deleteSet"];

const wireDeletes = Symbol("wireDeletes");

/** Yjs's transaction delete set includes cascades; the wire set identifies explicit peer deletes. */
function applyHistoryUpdate(doc: Y.Doc, bytes: Uint8Array): void {
  const pending = doc.store.pendingDs;
  Y.transact(
    doc,
    (tr) => {
      tr.meta.set(wireDeletes, () => {
        const ds = Y.decodeUpdate(bytes).ds;
        return pending === null ? ds : Y.mergeDeleteSets([ds, Y.decodeUpdateV2(pending).ds]);
      });
      Y.applyUpdate(doc, bytes);
    },
    null,
    false
  );
}

function recordRange(ds: DeleteSet, item: Y.Item): void {
  const range = { clock: item.id.clock, len: item.length };
  const ranges = ds.clients.get(item.id.client);
  if (ranges) ranges.push(range);
  else ds.clients.set(item.id.client, [range]);
}

/** Extend only the removal's local history. The block stays physically deleted on every replica. */
function trackRemovedText(doc: Y.Doc, manager: Y.UndoManager): void {
  const owners = new Map<Y.Text, StackItem>();
  const textsByStep = new WeakMap<StackItem, Y.Text[]>();
  manager.on("stack-item-popped", ({ stackItem }) => {
    for (const text of textsByStep.get(stackItem) ?? []) owners.delete(text);
  });
  manager.on("stack-cleared", ({ undoStackCleared }) => {
    if (undoStackCleared) owners.clear();
  });
  doc.on("afterTransaction", (tr: Y.Transaction) => {
    if (tr.local) {
      const owner = manager.undoStack.at(-1);
      if (!owner || owner.deletions !== tr.deleteSet) return;
      Y.iterateDeletedStructs(tr, tr.deleteSet, (item) => {
        if (!(item instanceof Y.Item && item.content instanceof Y.ContentType && item.content.type instanceof Y.Text))
          return;
        const block = item.parent instanceof Y.Map ? item.parent._item : null;
        if (
          item.parentSub === "content" &&
          block?.parent === doc.getMap("blocks") &&
          Y.isDeleted(tr.deleteSet, block.id)
        ) {
          owners.set(item.content.type, owner);
          const texts = textsByStep.get(owner) ?? [];
          texts.push(item.content.type);
          textsByStep.set(owner, texts);
        }
      });
      return;
    }
    if (!owners.size) return;

    const changes = new Map<StackItem, { added: DeleteSet; excluded: DeleteSet }>();
    const changeFor = (owner: StackItem) => {
      let change = changes.get(owner);
      if (!change) {
        change = { added: Y.createDeleteSet(), excluded: Y.createDeleteSet() };
        changes.set(owner, change);
      }
      return change;
    };
    // An insertion into a deleted Y.Text is immediately deleted by Yjs. Keep its
    // original CRDT position and formatting items until the manager redoes them.
    Y.iterateDeletedStructs(tr, tr.deleteSet, (item) => {
      if (!(item instanceof Y.Item && item.parent instanceof Y.Text)) return;
      const owner = owners.get(item.parent);
      if (!owner || item.id.clock < (tr.beforeState.get(item.id.client) ?? 0)) return;
      if (!(item.content instanceof Y.ContentString || item.content instanceof Y.ContentFormat)) return;
      item.keep = true;
      recordRange(changeFor(owner).added, item);
    });
    const readDeletes = tr.meta.get(wireDeletes) as (() => DeleteSet) | undefined;
    if (readDeletes) {
      const ds = readDeletes();
      Y.iterateDeletedStructs(tr, ds, (item) => {
        if (!(item instanceof Y.Item && item.parent instanceof Y.Text)) return;
        const owner = owners.get(item.parent);
        const textItem = item.parent._item;
        if (!owner || !textItem) return;
        // A snapshot that echoes the removal does not retract a known insertion.
        // Text first received already deleted is not evidence of a live insertion.
        const known = item.id.clock < (tr.beforeState.get(item.id.client) ?? 0);
        if (known && Y.isDeleted(ds, textItem.id)) return;
        recordRange(changeFor(owner).excluded, item);
      });
    }
    for (const [owner, { added, excluded }] of changes) {
      if (added.clients.size) owner.deletions = Y.mergeDeleteSets([owner.deletions, added]);
      // The manager never restores a range in both sets: it was already
      // deleted independently of this removal. Keep both sets local to history.
      if (excluded.clients.size) owner.insertions = Y.mergeDeleteSets([owner.insertions, excluded]);
    }
  });
}

export { applyHistoryUpdate, trackRemovedText };
