import { useMemo, useState } from "react";

import type { DatabaseBridge, DatabaseProjection } from "../bridge";
import type { GridBodyProps } from "../grid/models";
import type { GridViewAttrs } from "../grid/view-state";
import { useDatabaseTableSession } from "../use-database-table";
import { BlockViewBar } from "./BlockViewBar";
import { NamedViewBar } from "./NamedViewBar";
import { blockLayoutPatch, blockPreferences } from "./block-preferences";
import type { ViewPatchSource } from "./named-views-state";
import { gridPreferences, patchPreferences, prunePreferences } from "./preferences";
import { useNamedViews } from "./use-named-views";
import { usePendingColumnDeletes } from "./use-pending-column-deletes";

type Query = Pick<GridViewAttrs, "filter" | "sort" | "summaries">;

function queryOf({ filter, sort, summaries }: Query): Query {
  return {
    summaries: summaries?.length ? summaries : undefined,
    filter: filter?.conditions.length || filter?.groups?.length ? filter : undefined,
    sort: sort?.length ? sort : undefined,
  };
}

/** Confirm the projected stream before opening a private watch. A named view then
 * replaces the query, not the table session, its history or the article's attrs. */
function useGridSession(props: GridBodyProps, source: DatabaseBridge, expected?: DatabaseProjection) {
  const { tableId, grants, blockId } = props;
  const eligible = !!expected && !!grants?.read && !!source.extensions?.views;
  const [query, setQuery] = useState<Query & { local?: boolean }>({});
  const { filter, sort, summaries } = eligible ? query : props;
  const session = useDatabaseTableSession(
    source,
    tableId,
    filter,
    sort,
    expected,
    !props.readOnly && grants?.editData === true,
    eligible,
    summaries
  );
  const { data, views, viewVersion, recovery } = session;
  // Refresh private registration only after the table's replacement handshake.
  // Ordinary filter/sort registrations retain the existing acknowledged watch.
  const [resumed, setResumed] = useState(0);
  if (eligible && data.phase === "ready" && resumed !== recovery) {
    setResumed(recovery);
    if (query.filter || query.sort || query.summaries) setQuery({});
  }
  const watch = useMemo(() => (eligible && views ? { ...views } : undefined), [eligible, views, resumed]);
  const revoked = data.phase === "broken" && (data.errorCode === "forbidden" || data.errorCode === "not_found");
  const state = useNamedViews({
    tableId,
    views: resumed === recovery ? watch : undefined,
    grants: revoked ? undefined : grants,
    embedded: blockId !== undefined,
    channel: props.bridge,
    version: viewVersion,
  });
  const controller = watch && state.verified !== watch ? { ...state, list: undefined, draft: undefined } : state;
  const { draft, readDraft, patch, dirty } = controller;
  const columns = data.table?.columns;
  const removal = usePendingColumnDeletes(columns, data.deleteColumn);
  const block = props.blockAttrs;
  const local = block?.viewSource === "block";
  const config = useMemo(() => {
    const selected = local ? blockPreferences(block) : draft?.config;
    return selected && columns ? prunePreferences(selected, columns) : selected;
  }, [block, local, draft, columns]);
  const attrs = useMemo(() => config && gridPreferences(config), [config]);
  const named = eligible && !!views;
  // During a reset, keep the query stable. Changing it would restart a terminal
  // subscription or issue a legacy query before the new handshake completes.
  if (revoked && (query.filter || query.sort || query.summaries)) {
    // Do not change subscription keys until an explicit retry. The next session
    // must establish access before using any personal settings again.
    return { session: { ...session, data: { ...data, retry: () => setQuery({}) } }, props };
  }
  if (eligible && data.phase === "ready" && resumed === recovery && (!named || attrs)) {
    const next = named ? queryOf(attrs ?? {}) : props;
    const summaries = config?.kind === "kanban" ? undefined : next.summaries;
    if (
      JSON.stringify([query.filter, query.sort, query.summaries]) !==
      JSON.stringify([next.filter, next.sort, summaries])
    ) {
      setQuery({ filter: next.filter, sort: next.sort, summaries, local });
    }
  }
  const blockBar =
    block && !(props.lockView && config) ? (
      <BlockViewBar
        local={local}
        locked={props.lockView}
        commonName={draft?.name}
        error={controller.error}
        reload={controller.reload}
        onChange={props.onViewChange}
      />
    ) : undefined;
  if (
    eligible &&
    (local || draft) &&
    query.filter &&
    data.phase === "broken" &&
    (data.errorCode === "invalid_filter" || data.errorCode === "invalid_operator")
  ) {
    // A local or remote source switch leaves the rejected query behind.
    if (block && query.local !== local) setQuery({});
    // A rejected common filter must never clear the dormant block filter.
    const clear = () => {
      const filter = { logic: "and" as const, conditions: [] };
      if (local) props.onViewChange({ filter });
      else if (!block) patch({ filter });
      setQuery({ sort: query.sort, summaries: query.summaries });
    };
    return {
      session,
      props,
      clear: block && !local ? undefined : clear,
      filterBar: blockBar,
      retryCommon: block && !local ? () => setQuery({}) : undefined,
    };
  }
  if (!named || !grants) return { session, props };
  if (block) {
    const locked = !local || !!props.lockView;
    const changeLayout = (change: Partial<NonNullable<typeof config>>) => {
      if (!locked && config) props.onViewChange(blockLayoutPatch(config, change));
    };
    const readView = () => (local ? props.readView() : attrs);
    return {
      session,
      bar: blockBar,
      viewId: config ? (local ? "block" : "common") : undefined,
      layout:
        config && session.board
          ? {
              config,
              extension: session.board,
              onChange: locked ? undefined : changeLayout,
              disabled: false,
            }
          : undefined,
      props: {
        ...props,
        ...attrs,
        rowHeight: local ? props.rowHeight : attrs?.rowHeight,
        lockView: locked,
        readView,
        readColumnOrder: () => readView()?.columnOrder,
      },
    };
  }
  const readConfig = () => {
    const current = readDraft();
    if (!current || current.id !== draft?.id) return;
    return columns ? prunePreferences(current.config, columns) : current.config;
  };
  const bar =
    props.lockView && draft ? undefined : (
      <NamedViewBar
        controller={{
          ...controller,
          save: async () => !removal.pending && controller.save(readConfig()),
          copy: async (name) => !removal.pending && controller.copy(name, readConfig()),
        }}
        saveDisabled={removal.pending}
        grants={grants}
      />
    );
  const readView = () => {
    const current = readConfig();
    return current && gridPreferences(current);
  };
  const onViewChange = (change: Record<string, unknown>, source?: ViewPatchSource) => {
    const current = readConfig();
    if (!props.lockView && current) patch(patchPreferences(current, change), source);
  };
  return {
    session: { ...session, data: { ...data, deleteColumn: removal.deleteColumn } },
    bar,
    viewId: draft?.id,
    layout:
      config && session.board
        ? {
            config,
            extension: session.board,
            onChange: props.lockView ? undefined : patch,
            disabled: controller.busy,
          }
        : undefined,
    props: {
      ...props,
      ...attrs,
      readView,
      readColumnOrder: () => readView()?.columnOrder,
      onViewChange,
      columnDeleteDisabled: removal.pending || controller.busy,
      onColumnRepair: (change: Record<string, unknown>) => onViewChange(change, "repair"),
      // A clean saved filter is repaired by the bridge and refreshed via the schema event.
      onFilterRepair: (change: Record<string, unknown>) => {
        if (dirty) onViewChange(change);
      },
    },
  };
}

export { useGridSession };
