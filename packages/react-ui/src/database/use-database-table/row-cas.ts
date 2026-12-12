import type { ProtocolCapability } from "../bridge";
import type { RefCell, RowRevision } from "./models";

function rowCas(revisions: RefCell<Map<string, RowRevision>>, capabilities: RefCell<readonly ProtocolCapability[]>) {
  const revisionOf = (rowId: string) => revisions.current.get(rowId)?.revision;
  const casOf = (rowId: string): { expectedRevision?: string } => {
    if (!capabilities.current.includes("cas")) return {};
    const revision = revisionOf(rowId);
    return revision === undefined ? {} : { expectedRevision: revision };
  };
  return { revisionOf, casOf };
}

export { rowCas };
