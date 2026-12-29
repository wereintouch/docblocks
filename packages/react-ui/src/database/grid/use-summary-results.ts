import { useEffect, useState } from "react";

import type { DatabaseSummary } from "docblocks-core";

import { BridgeError, summarizeRows } from "../bridge";
import type { BridgeColumn, DatabaseBridge, TableSnapshot } from "../bridge";
import type { useGridSession } from "../views/use-grid-session";

type SummarySession = Pick<
  ReturnType<typeof useGridSession>["session"],
  "data" | "refreshing" | "bridge" | "summarySnapshot"
>;
type Results = TableSnapshot["summaries"] | null;

/** Legacy bridges expose only pages. Never publish partial results or advance the visible grid cursor. */
async function readSummaryPages(
  bridge: DatabaseBridge,
  tableId: string,
  { page }: TableSnapshot,
  columns: BridgeColumn[],
  requests: DatabaseSummary[],
  current: () => boolean
) {
  const { asOfSeq, queryFingerprint, schemaRevision } = page;
  const rows = [...page.rows];
  let cursor = page.nextCursor;
  const seen = new Set<string>();
  while (cursor !== null) {
    if (seen.has(cursor)) throw new BridgeError("cursor_expired", "Repeated summary cursor.");
    seen.add(cursor);
    const next = await bridge.queryNextPage(tableId, { cursor, asOfSeq, queryFingerprint });
    if (!current()) return;
    if (
      next.asOfSeq !== asOfSeq ||
      next.queryFingerprint !== queryFingerprint ||
      next.schemaRevision !== schemaRevision
    ) {
      throw new BridgeError("cursor_expired", "The summary snapshot changed.");
    }
    for (const row of next.rows) rows.push(row);
    cursor = next.nextCursor;
  }
  return summarizeRows(columns, rows, requests);
}

function useSummaryResults(session: SummarySession, tableId: string, summaries?: DatabaseSummary[]): Results {
  const { bridge, data, refreshing, summarySnapshot } = session;
  const snapshot = refreshing ? undefined : summarySnapshot;
  const columns = data.table?.columns;
  const server = data.capabilities.includes("columnSummariesV1");
  const [local, setLocal] = useState<{ snapshot: TableSnapshot; results: Results }>();
  // The snapshot changes on each query, including edits to the requested operations.
  useEffect(() => {
    if (server || !snapshot || !columns || !summaries?.length) return;
    let active = true;
    const current = () => active;
    const load = async () => {
      try {
        const results = await readSummaryPages(bridge, tableId, snapshot, columns, summaries, current);
        if (active) setLocal({ snapshot, results });
      } catch {
        if (active) setLocal({ snapshot, results: null });
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [bridge, tableId, snapshot, columns, summaries, server]);
  if (snapshot == null) return snapshot;
  if (server) return snapshot.summaries ?? null;
  return local?.snapshot === snapshot ? local.results : undefined;
}

export { useSummaryResults };
export type { SummarySession };
