import type { DatabaseAttrs } from "docblocks-core";

import type { MutationContext, SubscriptionHandle } from "../event-types";
import type { FilterInput, Id, Revision, SortInput } from "../wire-types";
import type { BoardLaneKey } from "./board";

type GridViewPreferences = Pick<
  DatabaseAttrs,
  "columnWidths" | "columnOrder" | "hiddenColumns" | "frozenColumns" | "rowHeight" | "summaries"
>;

interface BoardViewPreferences {
  /** Null when the grouping field has not been configured or no longer exists. */
  groupColumnId: Id | null;
  /** Null when the card title uses the fallback. */
  titleColumnId: Id | null;
  /** Additional fields on the board card, after the title. */
  fieldIds: Id[];
  /** Visible row dialog fields in display order. Omission retains the card title and fields of older views. */
  detailFieldIds?: Id[];
  laneOrder: BoardLaneKey[];
  hiddenLanes: BoardLaneKey[];
}

interface NamedViewConfig {
  kind: "grid" | "kanban";
  filter: FilterInput;
  sort: SortInput;
  /** Both layouts are retained when the active kind changes. */
  grid: GridViewPreferences;
  board: BoardViewPreferences;
}

type NamedViewScope = "common" | "personal";

interface NamedView<Scope extends NamedViewScope = NamedViewScope> {
  id: Id;
  scope: Scope;
  name: string;
  revision: Revision;
  config: NamedViewConfig;
}

interface NamedViewList {
  common: NamedView<"common">;
  personal: NamedView<"personal">[];
  /** The caller's last standalone choice, or the common view if unavailable. */
  lastPersonalOrCommonId: Id;
}

interface PersonalViewObserver {
  /** A private reread signal for other sessions of the same owner, never the originating session. */
  onInvalidate: () => void;
  /** Runs after the renewed watch is acknowledged, before the list is reread. */
  onReconnect: () => void;
}

/** Personal view mutations and selection changes produce no public receipt, event or table sequence. */
interface ViewsExtension {
  /** Requires table read access. Returns the common view and only the authenticated caller's personal views. */
  listViews(tableId: Id): Promise<NamedViewList>;
  /** Requires managePersonalViews. A copy is a create with the source config and a new ID. */
  createView(
    tableId: Id,
    input: { name: string; config: NamedViewConfig },
    ctx: MutationContext
  ): Promise<NamedView<"personal">>;
  /**
   * Requires saveCommonView for the common view and managePersonalViews for the caller's personal views.
   * The input revision is authoritative: a different ctx.expectedRevision rejects with validation
   * and reason revision_mismatch; an outdated input revision rejects with conflict.
   * A successful common save emits one invalidate on the existing public table feed.
   */
  saveView(
    tableId: Id,
    viewId: Id,
    input: { name: string; config: NamedViewConfig; expectedRevision: Revision },
    ctx: MutationContext
  ): Promise<NamedView>;
  /**
   * Requires managePersonalViews and ownership. The common view cannot be deleted.
   * A different ctx.expectedRevision rejects with validation and reason revision_mismatch;
   * an outdated input revision rejects with conflict.
   */
  deleteView(tableId: Id, viewId: Id, input: { expectedRevision: Revision }, ctx: MutationContext): Promise<{ id: Id }>;
  /** Persists the caller's standalone selection of an accessible view. Embeds keep their selection local. */
  setLastView(tableId: Id, viewId: Id, ctx: MutationContext): Promise<void>;
  /**
   * Resolves after the private watch is acknowledged. Subscribe before reading the view list.
   * The adapter checks table read access on registration and on delivery.
   */
  subscribePersonal(tableId: Id, observer: PersonalViewObserver): Promise<SubscriptionHandle>;
}

export type {
  BoardViewPreferences,
  GridViewPreferences,
  NamedView,
  NamedViewConfig,
  NamedViewList,
  NamedViewScope,
  PersonalViewObserver,
  ViewsExtension,
};
