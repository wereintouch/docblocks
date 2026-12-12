/**
 * The bootstrap's snapshot over the block's view: the view as it stands;
 * a stale view (a column deleted outside the grid / a changed operator
 * catalog) rejects — the schema is read, the view normalized over it (the
 * missing columns' conditions and sort keys drop), the caller gets the
 * normalized attrs to repair the document, and the read retries (the
 * invalid columns never reach the consumer twice).
 */
import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { DatabaseBridge, FilterInput, SortInput, TableDescription, TableSnapshot } from "../bridge";
import { isBridgeError } from "../bridge";
import type { RefCell } from "./models";
import { snapshotForView } from "./projected-filter";
import type { TableStreamState } from "./table-stream-state";
import type { BlockView } from "./view-over-schema";

/** The stale view's rejection codes (a deleted column / a changed operator
 *  catalog — the bootstrap's repair stands only these). */
const STALE_VIEW_CODES = new Set(["invalid_filter", "invalid_operator", "invalid_column"]);

interface BootstrapSnapshotContext {
  expectedProjection?: TableStreamState["expectedProjection"];
  bridge: DatabaseBridge;
  tableId: string;
  filter?: DatabaseFilterPayload;
  sort?: DatabaseSortKey[];
  wireQuery: (view: BlockView) => { filter?: FilterInput; sort?: SortInput };
  /** The view over the last known schema (the repair's source). */
  currentView: () => BlockView;
  /** The schema's cell (the repair writes the fresh schema back). */
  descriptionRef: RefCell<TableDescription | null>;
  setNormalizedView: (view: BlockView | undefined) => void;
  isCurrent: () => boolean;
}

/** The bootstrap's snapshot, repaired over a stale view. */
async function bootstrapSnapshotOf(context: BootstrapSnapshotContext): Promise<TableSnapshot> {
  const { bridge, tableId, filter, sort, wireQuery, currentView, descriptionRef, setNormalizedView } = context;
  const initialQuery = wireQuery(currentView());
  try {
    return await snapshotForView(bridge, tableId, initialQuery, context, context.isCurrent);
  } catch (viewError) {
    const staleView =
      isBridgeError(viewError) && STALE_VIEW_CODES.has(viewError.code) && (filter !== undefined || sort !== undefined);
    if (!staleView || !context.isCurrent()) throw viewError;
    const description = await bridge.describeTable(tableId);
    if (!context.isCurrent()) throw viewError;
    descriptionRef.current = description;
    const normalized = currentView();
    const changed =
      JSON.stringify(normalized.filter ?? null) !== JSON.stringify(filter ?? null) ||
      JSON.stringify(normalized.sort ?? null) !== JSON.stringify(sort ?? null);
    const repairedQuery = wireQuery(normalized);
    if (
      context.expectedProjection &&
      (viewError.code === "invalid_filter" || viewError.code === "invalid_operator") &&
      JSON.stringify(initialQuery) === JSON.stringify(repairedQuery)
    ) {
      throw viewError;
    }
    if (changed) setNormalizedView(normalized);
    return snapshotForView(bridge, tableId, repairedQuery, context, context.isCurrent);
  }
}

export { bootstrapSnapshotOf };
export type { BootstrapSnapshotContext };
