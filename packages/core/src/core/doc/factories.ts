/** The Doc's construction entry points: the fresh doc, the CRDT snapshot
 *  restore, and the schema-JSON build. */
import type { DocJSON } from "@docblocks-core/schema";

import { Doc } from "./doc";
import type { CreateDocOptions, OpenDocOptions } from "./models";

/**
 * Create a new document. Initial state: only the root block (empty page),
 * whose id equals the document id. No auto first paragraph.
 *
 * To open an EXISTING document (its state arrives over sync), use
 * `openDoc` — a fresh doc's seed would be pushed into the room as an edit.
 */
function createDoc(options: CreateDocOptions = {}): Doc {
  return Doc.create(options);
}

/**
 * Open an existing document by id, for its state to arrive over sync.
 *
 * The doc starts with a completely unwritten CRDT state — no layout seed,
 * no metadata write — so the sync session's bootstrap sends nothing and an
 * unchanged document gains no version on the server. Until the first sync
 * the reads are empty and `doc.meta.id` reports the opened id (a JS-side
 * stand, not document data). The layout and the metadata are the server's:
 * a local write before that state arrives is rejected with
 * `InvalidOperationError`, so the document is written only over the state
 * that landed.
 */
function openDoc(options: OpenDocOptions): Doc {
  return Doc.open(options);
}

/**
 * Restore a document from a CRDT snapshot.
 *
 * Expects a FULL snapshot state and throws InvalidSnapshotError otherwise
 * (e.g. on an incremental diff): a delta applied to an empty doc is a silent
 * partial document, so the state is validated on load. Stored updates can
 * be replayed against the base before its structural layout is normalized.
 */
function loadDoc(bytes: Uint8Array, updates?: readonly Uint8Array[]): Doc {
  return Doc.load(bytes, updates);
}

/**
 * Build a document from schema JSON. Validates first and throws the
 * ValidationError list as-is on violations. The legacy nesting form is
 * valid input and is normalized to the flat form on load. Runs are written
 * as given.
 */
function fromJSON(json: DocJSON): Doc {
  return Doc.fromJSON(json);
}

export { createDoc, fromJSON, loadDoc, openDoc };
