import { useEffect, useRef } from "react";

import type { Block, Doc } from "docblocks-core";

import type { EditorStore } from "../../state";
import { normalizeGrid } from "./normalize-grid";

function useGridNormalization(doc: Doc, store: EditorStore, rootId: string, ready: boolean, viewMode: boolean) {
  const entry = useRef({ doc, rootId, completed: false });
  useEffect(() => {
    if (entry.current.doc !== doc || entry.current.rootId !== rootId) {
      entry.current = { doc, rootId, completed: false };
    }
    if (viewMode) {
      entry.current.completed = false;
      return;
    }
    if (!ready || entry.current.completed) return;
    entry.current.completed = true;
    const blocks: Record<string, Block> = Object.create(null);
    const read = (id: string) => {
      const block = doc.getBlock(id);
      if (block) blocks[id] = block;
      return block;
    };
    read(rootId);
    const rootChildren = doc.getChildren(rootId);
    for (const id of rootChildren) {
      if (read(id)?.type !== "surface") continue;
      for (const child of doc.getChildren(id)) read(child);
    }
    const patches = normalizeGrid(blocks, rootId, rootChildren);
    if (patches.length) doc.applyMaintenancePatches(patches);
  }, [doc, store, rootId, ready, viewMode]);
}

export { useGridNormalization };
