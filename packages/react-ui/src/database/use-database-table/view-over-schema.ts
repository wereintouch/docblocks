/**
 * The block's view over the last known schema: a column the schema no
 * longer has drops from the filter conditions / the sort keys — the query
 * never sends the unknown column (the consumer rejects it), and the
 * bootstrap's stale-view repair normalizes over the same rule.
 */
import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { FilterInput, SortInput } from "../bridge";
import { filterOverColumns, sortOverColumns } from "../grid/view-state";

/** The block's view state (the query's / the repair's source). */
interface BlockView {
  filter?: DatabaseFilterPayload;
  sort?: (DatabaseSortKey & { nulls?: "first" | "last" })[];
}

/** The schema's normalization of the view (an unknown schema = the raw
 *  view — the first read stands before the schema is known). */
function viewOverSchema(view: BlockView, columns: readonly { id: string }[] | undefined): BlockView {
  return {
    filter: columns === undefined ? view.filter : filterOverColumns(view.filter, columns),
    sort: columns === undefined ? view.sort : sortOverColumns(view.sort, columns),
  };
}

function wireQuery(view: BlockView): { filter?: FilterInput; sort?: SortInput } {
  return {
    filter: view.filter,
    sort: view.sort?.length
      ? view.sort.map(({ columnId, direction, nulls }) => ({
          fieldId: columnId,
          direction,
          ...(nulls ? { nulls } : {}),
        }))
      : undefined,
  };
}

export { viewOverSchema, wireQuery };
export type { BlockView };
