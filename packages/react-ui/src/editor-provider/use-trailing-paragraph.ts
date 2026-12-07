import { useLayoutEffect } from "react";

import type { BlockId, Doc } from "docblocks-core";

import { ensureTrailingParagraph } from "../editing/block-commands";

/** Keeps a caret home after a non-text tail in a full-document editor. */
function useTrailingParagraph(doc: Doc, rootBlockId: BlockId | undefined, editing: boolean): void {
  // Layout cleanup invalidates queued work at the commit that makes the
  // editor read-only, replaces its document, or unmounts it.
  useLayoutEffect(() => {
    if (rootBlockId !== undefined || !editing) return;
    let active = true;
    const ensure = () => {
      // An empty document belongs to the consumer's seeder or empty state.
      if (!active || doc.getChildren(doc.meta.id).length === 0) return;
      ensureTrailingParagraph(doc, doc.meta.id);
    };
    ensure();
    // Defer past the remote transaction so the insertion has local origin.
    const unsubscribe = doc.onRemoteChange(() => queueMicrotask(ensure));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [doc, rootBlockId, editing]);
}

export { useTrailingParagraph };
