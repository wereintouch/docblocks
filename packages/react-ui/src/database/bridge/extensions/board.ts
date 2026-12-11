import type { MutationContext, MutationReceipt } from "../event-types";
import type { FilterInput, Id, PageSnapshot, Revision, SortInput } from "../wire-types";
import type { Reversible } from "./history";

interface BoardQuery {
  groupColumnId: Id;
  filter?: FilterInput;
  sort?: SortInput;
}

/** A single-select enum option ID, or null for a nullable grouping field's unassigned lane. */
type BoardLaneKey = Id | null;

interface BoardLane {
  key: BoardLaneKey;
  label: string;
  color?: string;
  /** All matching rows in the lane, not just the current page. */
  count: number;
}

interface BoardSnapshot {
  asOfSeq: number;
  queryFingerprint: string;
  lanes: BoardLane[];
}

type BoardCardPlacement = { mode: "keepOrder" } | { mode: "before" | "after"; anchorRowId: Id } | { mode: "emptyLane" };

/** Board changes use the existing table subscription from the snapshot head. */
interface BoardExtension {
  /** Reads matching counts and lane metadata, including empty options, at one table head. */
  snapshotBoard(tableId: Id, query: BoardQuery): Promise<BoardSnapshot>;
  /**
   * Reads up to ten rows. A null cursor starts the lane at the supplied snapshot
   * head. An expired cursor requires a fresh board snapshot.
   */
  readLane(
    tableId: Id,
    input: { query: BoardQuery; key: BoardLaneKey; asOfSeq: number; queryFingerprint: string; cursor: string | null }
  ): Promise<PageSnapshot>;
  /**
   * Atomically changes the grouping value and, if needed, the physical order.
   * With a nonempty sort, only keepOrder between lanes is valid. An expired
   * snapshot context rejects without writing. The query stays out of the public receipt.
   */
  moveCard(
    tableId: Id,
    input: {
      rowId: Id;
      expectedRowRevision: Revision;
      query: BoardQuery;
      queryFingerprint: string;
      asOfSeq: number;
      toLane: BoardLaneKey;
      placement: BoardCardPlacement;
    },
    ctx: MutationContext
  ): Promise<MutationReceipt<Reversible>>;
}

export type { BoardCardPlacement, BoardExtension, BoardLane, BoardLaneKey, BoardQuery, BoardSnapshot };
