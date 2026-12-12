import { Card } from "../../shared/ui/Card";
import { BridgeError } from "../bridge";
import type { DatabaseBridge, DatabaseProjection } from "../bridge";
import { useGridSession } from "../views/use-grid-session";
import { GridContent } from "./GridContent";
import { GridBrokenCard, GridLoadingCard } from "./GridStateCards";
import type { GridBodyProps } from "./models";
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
  const { session, props: active, bar, viewId, clear, layout } = useGridSession(props, source, expected);
  if (clear)
    return (
      <GridBrokenCard
        blockId={props.blockId}
        tableId={props.tableId}
        error={session.data.error}
        onRetry={session.data.retry}
        invalidFilter
        onClearFilter={clear}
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
  return <GridContent key={viewId} {...active} session={session} bar={bar} layout={layout} expected={expected} />;
}

export { GridBody };
