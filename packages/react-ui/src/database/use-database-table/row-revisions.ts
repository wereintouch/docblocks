import type { MutationReceipt, Revision } from "../bridge";
import type { RowRevision } from "./models";

/** Revision tokens are opaque; only the sequence of a row observation orders them. */
function recordRowRevision(
  revisions: Map<string, RowRevision>,
  rowId: string,
  revision: Revision,
  asOfSeq: number
): void {
  const known = revisions.get(rowId);
  if (known === undefined || asOfSeq > known.asOfSeq) revisions.set(rowId, { revision, asOfSeq });
}

function recordReceiptRevisions(revisions: Map<string, RowRevision>, receipt: MutationReceipt<unknown>): void {
  for (const [rowId, revision] of Object.entries(receipt.revisions)) {
    recordRowRevision(revisions, rowId, revision, receipt.committedSeq);
  }
}

export { recordReceiptRevisions, recordRowRevision };
