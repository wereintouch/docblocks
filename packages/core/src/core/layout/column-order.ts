import * as Y from "yjs";

/** Visible columns keep the first occurrence of each ID after concurrent moves. */
function columnIdsOf(order: unknown): string[] {
  if (!(order instanceof Y.Array)) return [];
  const ids = new Set<string>();
  for (const id of order.toArray() as unknown[]) {
    if (typeof id === "string") ids.add(id);
  }
  return [...ids];
}

export { columnIdsOf };
