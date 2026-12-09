/**
 * The legacy attrs aux subscription (the events.ts reactivity's fifth
 * top-level observer): a stand entry — an arrival or its undo — reaches the
 * block's consumers even when the winning canonical container stands
 * unchanged (a lost concurrent container creation orphans the arriving
 * write's mirror, so the aux entry is the only visible trace of it).
 *
 * The aux keys are untrusted wire data: parsed as the strict identity
 * tuples (parseStandKey), anything else stands inert. The entry's marker
 * value stands the block id (the write path's report); a removed block's
 * stand is swept with it, so a stand-only arrival of a dead block stands no
 * report (the marker's absence). The caller's report feeds the per-
 * transaction pending set, so a block the same transaction's canonical ops
 * already report is reported exactly once.
 *
 * A doc that never wrote the aux map has no wire presence; attaching the
 * observer stands zero updates and zero encoded bytes.
 */
import * as Y from "yjs";

import { LEGACY_ATTRS_AUX_NAME, auxMarkerKey, parseStandKey } from "./commands/legacy-attrs";

/**
 * Subscribes to the doc's legacy attrs aux map; reports the block id of
 * every changed attr entry (the marker's value). Returns the detach (the
 * events hub calls it on teardown).
 */
function attachLegacyAttrsAux(ydoc: Y.Doc, reportBlock: (blockId: string) => void): () => void {
  const aux = ydoc.getMap(LEGACY_ATTRS_AUX_NAME);
  const observer = (event: Y.YMapEvent<unknown>): void => {
    event.keys.forEach((_change, key) => {
      const parsed = parseStandKey(key);
      if (parsed === null || parsed.kind !== "entry") return;
      const marker = aux.get(auxMarkerKey(parsed.identity));
      if (typeof marker === "string") reportBlock(marker);
    });
  };
  aux.observe(observer);
  return () => {
    aux.unobserve(observer);
  };
}

export { attachLegacyAttrsAux };
