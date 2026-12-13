import { useMemo, useState } from "react";

import type { DatabaseBridge, DatabaseProjection } from "../bridge";
import type { GridBodyProps } from "../grid/models";
import type { GridViewAttrs } from "../grid/view-state";
import { useDatabaseTableSession } from "../use-database-table";
import { NamedViewBar } from "./NamedViewBar";
import { gridPreferences, patchPreferences, prunePreferences } from "./preferences";
import { useNamedViews } from "./use-named-views";

type Query = Pick<GridViewAttrs, "filter" | "sort">;

function queryOf({ filter, sort }: Query): Query {
  return {
    filter: filter?.conditions.length || filter?.groups?.length ? filter : undefined,
    sort: sort?.length ? sort : undefined,
  };
}

/** Confirm the projected stream before opening a private watch. A named view then
 * replaces the query, not the table session, its history or the article's attrs. */
function useGridSession(props: GridBodyProps, source: DatabaseBridge, expected?: DatabaseProjection) {
  const { tableId, grants, blockId } = props;
  const eligible = !!expected && !!grants?.read && !!source.extensions?.views;
  const [query, setQuery] = useState<Query>({});
  const { filter, sort } = eligible ? query : props;
  const session = useDatabaseTableSession(
    source,
    tableId,
    filter,
    sort,
    expected,
    !props.readOnly && grants?.editData === true,
    eligible
  );
  const { data, views, viewVersion, recovery } = session;
  // Refresh private registration only after the table's replacement handshake.
  // Ordinary filter/sort registrations retain the existing acknowledged watch.
  const [resumed, setResumed] = useState(0);
  if (eligible && data.phase === "ready" && resumed !== recovery) {
    setResumed(recovery);
    if (query.filter || query.sort) setQuery({});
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
  const config = useMemo(
    () => (draft && columns ? prunePreferences(draft.config, columns) : draft?.config),
    [draft, columns]
  );
  const attrs = useMemo(() => config && gridPreferences(config), [config]);
  const named = eligible && !!views;
  // During a reset, keep the query stable. Changing it would restart a terminal
  // subscription or issue a legacy query before the new handshake completes.
  if (revoked && (query.filter || query.sort)) {
    // Do not change subscription keys until an explicit retry. The next session
    // must establish access before using any personal settings again.
    return { session: { ...session, data: { ...data, retry: () => setQuery({}) } }, props };
  }
  if (eligible && data.phase === "ready" && resumed === recovery && (!named || attrs)) {
    const next = named ? queryOf(attrs ?? {}) : props;
    if (JSON.stringify([query.filter, query.sort]) !== JSON.stringify([next.filter, next.sort])) {
      setQuery({ filter: next.filter, sort: next.sort });
    }
  }
  if (
    eligible &&
    draft &&
    query.filter &&
    data.phase === "broken" &&
    (data.errorCode === "invalid_filter" || data.errorCode === "invalid_operator")
  ) {
    // The failed bootstrap has revoked bridge operations. Only edit the local draft;
    // the fresh unfiltered query must pass negotiation again before any save.
    const clear = () => {
      patch({ filter: { logic: "and", conditions: [] } });
      setQuery({ sort: query.sort });
    };
    return { session, props, clear };
  }
  if (!named || !grants) return { session, props };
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
          save: () => controller.save(readConfig()),
          copy: (name) => controller.copy(name, readConfig()),
        }}
        grants={grants}
      />
    );
  const readView = () => {
    const current = readConfig();
    return current && gridPreferences(current);
  };
  const onViewChange = (change: Record<string, unknown>) => {
    const current = readConfig();
    if (!props.lockView && current) patch(patchPreferences(current, change));
  };
  return {
    session,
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
      // A clean saved filter is repaired by the bridge and refreshed via the schema event.
      onFilterRepair: (change: Record<string, unknown>) => {
        if (dirty) onViewChange(change);
      },
    },
  };
}

export { useGridSession };
