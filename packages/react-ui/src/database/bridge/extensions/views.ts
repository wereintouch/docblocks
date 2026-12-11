import type { DatabaseAttrs } from "docblocks-core";

import type { MutationContext, SubscriptionHandle } from "../event-types";
import type { FilterInput, Id, Revision, SortInput } from "../wire-types";
import type { BoardLaneKey } from "./board";

type GridViewPreferences = Pick<DatabaseAttrs, "columnWidths" | "columnOrder" | "hiddenColumns" | "frozenColumns">;

interface BoardViewPreferences {
  /** Null when the grouping field has not been configured or no longer exists. */
  groupColumnId: Id | null;
  /** Null when the card title uses the fallback. */
  titleColumnId: Id | null;
  fieldIds: Id[];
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
  /** A private signal to reread the view list; it carries no table event. */
  onInvalidate: () => void;
  /** Runs after the renewed watch is acknowledged, before the list is reread. */
  onReconnect: () => void;
}

interface ViewsExtension {
  /** Returns the common view and only the authenticated caller's personal views. */
  listViews(tableId: Id): Promise<NamedViewList>;
  /** Creates a personal view. Personal mutations never enter the public table feed. */
  createView(
    tableId: Id,
    input: { name: string; config: NamedViewConfig },
    ctx: MutationContext
  ): Promise<NamedView<"personal">>;
  /** Saving the common view emits a public configuration invalidation. */
  saveView(
    tableId: Id,
    viewId: Id,
    input: { name: string; config: NamedViewConfig; expectedRevision: Revision },
    ctx: MutationContext
  ): Promise<NamedView>;
  /** The common view cannot be deleted. */
  deleteView(tableId: Id, viewId: Id, input: { expectedRevision: Revision }, ctx: MutationContext): Promise<{ id: Id }>;
  /** Persists the caller's selection for standalone tables only. */
  setLastView(tableId: Id, viewId: Id, ctx: MutationContext): Promise<void>;
  /** Resolves after the private watch is acknowledged. Subscribe before reading the view list. */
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
