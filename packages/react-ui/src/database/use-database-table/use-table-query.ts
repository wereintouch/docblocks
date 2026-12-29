import { useRef, useState } from "react";

import {
  DATABASE_SUMMARY_OPS,
  type DatabaseFilterPayload,
  type DatabaseSortKey,
  type DatabaseSummary,
} from "docblocks-core";

import type { PageQuery, TableSnapshot } from "../bridge";
import type { TableReadiness } from "./use-table-scope";
import { type BlockView, wireQuery } from "./view-over-schema";

/** A later visit to the same settings must not revive an earlier read. */
function useTableQuery(
  readiness: TableReadiness,
  filter?: DatabaseFilterPayload,
  sort?: DatabaseSortKey[],
  summaries?: DatabaseSummary[]
) {
  // Undefined while loading, null if the latest snapshot could not be read.
  const [summarySnapshot, setSnapshot] = useState<TableSnapshot | null>();
  const requests = summaries?.filter(({ op }) => DATABASE_SUMMARY_OPS.includes(op));
  const queryKey = JSON.stringify([filter, sort, requests]);
  const active = useRef({ queryKey });
  if (active.current.queryKey !== queryKey) active.current = { queryKey };
  const token = active.current;
  function queryOf(view: BlockView): PageQuery {
    const query = wireQuery(view);
    if (readiness.supportsSummaries && requests?.length) return { ...query, summaries: requests };
    return query;
  }
  return {
    query: { filter, sort, queryKey, wireQuery: queryOf },
    isCurrentQuery: () => active.current === token,
    summarySnapshot,
    setSummarySnapshot: (snapshot?: TableSnapshot | null) => setSnapshot(requests?.length ? snapshot : undefined),
  };
}

export { useTableQuery };
