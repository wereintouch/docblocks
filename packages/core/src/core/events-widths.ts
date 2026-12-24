/**
 * The table-widths aux subscription (the events.ts reactivity's fourth
 * top-level observer): a legacy mirror entry — an arrival or its undo —
 * reaches the table block's consumers even when the winning canonical map
 * stands unchanged (a lost concurrent map creation orphans the arriving
 * write's mirror, so the aux entry is the only visible trace of it).
 *
 * The aux keys are untrusted wire data: parsed as the strict `[tableId,
 * columnId]` tuple (parseAuxWidthKey), anything else — the one-element
 * marker keys included — stands inert. The caller's report feeds the
 * per-transaction pending set, so a block the same transaction's canonical
 * ops already report is reported exactly once.
 *
 * A doc that never wrote the aux map has no wire presence; attaching the
 * observer stands zero updates and zero encoded bytes.
 */
import * as Y from "yjs";

import { WIDTHS_AUX_NAME, parseAuxWidthKey } from "./commands/table/widths";
import { effectiveBlockType } from "./layout/column-order";

/**
 * Subscribes to the doc's widths aux map; reports the table block id of
 * every changed column entry. Returns the detach (the events hub calls it
 * on teardown).
 */
function attachWidthsAux(ydoc: Y.Doc, reportTable: (tableId: string) => void): () => void {
  const blocks = ydoc.getMap("blocks");
  const observer = (event: Y.YMapEvent<unknown>): void => {
    event.keys.forEach((_change, key) => {
      const tuple = parseAuxWidthKey(key);
      if (tuple === null) return;
      const block = blocks.get(tuple[0]);
      if (block instanceof Y.Map && effectiveBlockType(block) === "table") reportTable(tuple[0]);
    });
  };
  const aux = ydoc.getMap(WIDTHS_AUX_NAME);
  aux.observe(observer);
  return () => {
    aux.unobserve(observer);
  };
}

export { attachWidthsAux };
