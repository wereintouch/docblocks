import { useStore } from "zustand";

import { useMemo } from "react";

import type { BlockId } from "docblocks-core";

import type { EditorState, EditorStore } from "./models";
import { subscribeRow } from "./row-subscriptions";
import type { RowTopic } from "./row-subscriptions";

/** Select from one block or its row-local chrome. Full-document selectors use the vanilla store. */
function useRowSelector<T>(store: EditorStore, id: BlockId, topic: RowTopic, select: (state: EditorState) => T): T {
  const source = useMemo<Pick<EditorStore, "getState" | "getInitialState" | "subscribe">>(
    () => ({
      getState: store.getState,
      getInitialState: store.getInitialState,
      subscribe: (listener) => subscribeRow(store, id, topic, listener),
    }),
    [store, id, topic]
  );
  return useStore(source, select);
}

function useRowSelected(store: EditorStore, id: BlockId): boolean {
  return useRowSelector(
    store,
    id,
    "chrome",
    (state) => state.selection.kind === "blocks" && state.selection.ids.includes(id)
  );
}

export { useRowSelected, useRowSelector };
