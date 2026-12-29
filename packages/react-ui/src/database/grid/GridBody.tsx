import { useLayoutEffect, useRef } from "react";

import { Card } from "../../shared/ui/Card";
import type { BoardAnchorMemory } from "../board/use-board-anchor";
import { BridgeError } from "../bridge";
import type { DatabaseBridge, DatabaseProjection } from "../bridge";
import { useGridSession } from "../views/use-grid-session";
import { GridContent } from "./GridContent";
import { GridBrokenCard, GridLoadingCard } from "./GridStateCards";
import type { GridBodyProps } from "./models";
import type { GridAnchorMemory } from "./use-grid-anchor";
import { useGridProjection } from "./use-grid-projection";

function GridBody(props: GridBodyProps) {
  const { result, retry, expected } = useGridProjection(props.bridge, props.projection);
  if (!result) return <GridLoadingCard blockId={props.blockId} />;
  if (result instanceof BridgeError) {
    return <GridBrokenCard blockId={props.blockId} tableId={props.tableId} error={result.message} onRetry={retry} />;
  }
  return <GridSession props={props} source={result} expected={expected} />;
}

function GridSession({
  props,
  source,
  expected,
}: {
  props: GridBodyProps;
  source: DatabaseBridge;
  expected?: DatabaseProjection;
}) {
  const {
    session,
    props: active,
    bar,
    viewId,
    clear,
    filterBar,
    retryCommon,
    layout,
  } = useGridSession(props, source, expected);
  const viewport = useRef<{ key: string; grid: GridAnchorMemory; board: BoardAnchorMemory }>(undefined);
  const displayed = useRef<string | null>(null);
  const surface = props.blockId ? (viewId ?? "legacy") : "standalone";
  const waiting = session.refreshing && displayed.current !== surface;
  useLayoutEffect(() => {
    displayed.current = !waiting && session.data.phase === "ready" && (!bar || viewId !== undefined) ? surface : null;
  });
  if (waiting) return <GridLoadingCard blockId={props.blockId} />;
  if (session.data.phase === "broken") viewport.current = undefined;
  else if (session.data.phase === "ready" && viewId !== undefined) {
    const key = JSON.stringify([viewId, active.filter, active.sort]);
    if (viewport.current?.key !== key) viewport.current = { key, grid: {}, board: { depths: new Map() } };
  }
  if (retryCommon || (clear && !props.lockView))
    return (
      <GridBrokenCard
        blockId={props.blockId}
        tableId={props.tableId}
        error={session.data.error}
        onRetry={retryCommon ?? session.data.retry}
        invalidFilter
        onClearFilter={clear}
        bar={filterBar}
      />
    );
  if (bar && viewId === undefined)
    return (
      <Card
        data-slot="docblocks/block"
        data-block-type="database"
        data-block-id={props.blockId}
        contentEditable={false}
      >
        {bar}
      </Card>
    );
  return (
    <GridContent
      key={props.blockId && viewId}
      {...active}
      session={session}
      viewId={viewId}
      bar={bar}
      viewport={viewport.current}
      layout={layout}
      expected={expected}
    />
  );
}

export { GridBody };
