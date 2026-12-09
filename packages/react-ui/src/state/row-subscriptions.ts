import type { BlockId, Selection } from "docblocks-core";

import type { EditorState, EditorStore } from "./models";

type RowTopic = "block" | "chrome";
type Snapshot = ReturnType<EditorStore["getState"]>;
type Listener = Parameters<EditorStore["subscribe"]>[0];
type Buckets = Map<BlockId, Set<Listener>>;
type Topics = Record<RowTopic, Buckets>;

const topicsByStore = new WeakMap<EditorStore, Topics>();
const NO_IDS: readonly BlockId[] = [];

function headId(selection: Selection): BlockId | undefined {
  return selection.kind === "text" ? (selection.to ?? selection.from).blockId : undefined;
}

function changedMembers(changed: Set<BlockId>, previous: readonly BlockId[], next: readonly BlockId[]): void {
  if (previous === next) return;
  const before = new Set(previous);
  const after = new Set(next);
  for (const id of before) if (!after.has(id)) changed.add(id);
  for (const id of after) if (!before.has(id)) changed.add(id);
}

/** Only membership, the active text head, collapse and pending uploads are row-local chrome. */
function chromeIds(state: Snapshot, prev: Snapshot): Set<BlockId> {
  const changed = new Set<BlockId>();
  if (state.selection !== prev.selection) {
    const from = headId(prev.selection);
    const to = headId(state.selection);
    if (from !== to) {
      if (from !== undefined) changed.add(from);
      if (to !== undefined) changed.add(to);
    }
    changedMembers(
      changed,
      prev.selection.kind === "blocks" ? prev.selection.ids : NO_IDS,
      state.selection.kind === "blocks" ? state.selection.ids : NO_IDS
    );
  }
  changedMembers(changed, prev.collapsedIds, state.collapsedIds);
  if (state.fileUpload !== prev.fileUpload) {
    if (prev.fileUpload !== null) changed.add(prev.fileUpload.blockId);
    if (state.fileUpload !== null) changed.add(state.fileUpload.blockId);
  }
  return changed;
}

function notify(bucket: Set<Listener> | undefined, state: Snapshot, prev: Snapshot): void {
  if (!bucket) return;
  for (const listener of [...bucket]) if (bucket.has(listener)) listener(state, prev);
}

/** Install before exposing the store. A synchronous commit observer keeps raw writes and resync on the same path. */
function installRowSubscriptions(store: EditorStore) {
  const topics: Topics = { block: new Map(), chrome: new Map() };
  topicsByStore.set(store, topics);
  const hints = new WeakMap<EditorState["blocks"], ReadonlySet<BlockId>>();
  type Commit = { state: Snapshot; prev: Snapshot; ids?: ReadonlySet<BlockId> };
  const queue: Commit[] = [];
  store.subscribe((state, prev) => {
    const ids = hints.get(state.blocks);
    hints.delete(state.blocks);
    queue.push({ state, prev, ids });
    // A listener can commit another snapshot. Deliver the current pair to all
    // its readers before delivering the nested pair, including DOM range captures.
    if (queue.length !== 1) return;
    try {
      for (const commit of queue) {
        const { state: next, prev: before } = commit;
        if (next.blocks !== before.blocks) {
          for (const id of commit.ids ?? [...topics.block.keys()]) {
            if (next.blocks[id] !== before.blocks[id]) notify(topics.block.get(id), next, before);
          }
        }
        if (topics.chrome.size > 0) {
          for (const id of chromeIds(next, before)) notify(topics.chrome.get(id), next, before);
        }
      }
    } finally {
      queue.length = 0;
    }
  });
  return (patch: Partial<EditorState>, touched: ReadonlySet<BlockId>) => {
    if (patch.blocks !== undefined) hints.set(patch.blocks, touched);
    store.setState(patch);
  };
}

function subscribeRow(store: EditorStore, id: BlockId, topic: RowTopic, listener: Listener): () => void {
  const buckets = topicsByStore.get(store)?.[topic];
  if (!buckets) throw new Error("Row subscriptions require an initialized editor store");
  let bucket = buckets.get(id);
  if (!bucket) buckets.set(id, (bucket = new Set()));
  const entry: Listener = (state, prev) => listener(state, prev);
  bucket.add(entry);
  return () => {
    if (bucket.delete(entry) && bucket.size === 0) buckets.delete(id);
  };
}

export { installRowSubscriptions, subscribeRow };
export type { RowTopic };
