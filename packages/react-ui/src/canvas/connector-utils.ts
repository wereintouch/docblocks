/** The canvas connector's stroke helpers: the arrowhead def's id over the
 * surface's id and the fill value (the per-value def — the token / the
 * selection's accent keep their legacy ids, the data color stands its own
 * id, the non-id characters are dropped — a hex's "#" would break the
 * url(#...) fragment), the line's effective width (the 1–4 data attr's
 * clamp stand + the selection's bump; the label chip's frame reads the
 * same stand), the connector's effective stroke (the selection's accent
 * wins, the data color (a hex) next, the token otherwise — the "none"
 * color stands the token, the line is still drawn, the paint is the
 * theme's). */
import type { Block, BlockId, ConnectorBlock } from "docblocks-core";

import { effectiveColorOf } from "./canvas-color";
import {
  CONNECTOR_SELECTED_STROKE,
  CONNECTOR_STROKE,
  DEFAULT_STROKE_WIDTH,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
  SELECTED_WIDTH_BUMP,
} from "./connector-constants";
import { connectorLineGeometryOf } from "./connector-line-geometry";
import type { CanvasSession } from "./viewport/viewport-store";

/**
 * The arrowhead def's id over the surface's id and the fill value (the
 * per-value def: the token / the selection's accent keep their legacy
 * ids, the data color stands its own id — the non-id characters are
 * dropped: a hex's "#" would break the url(#...) fragment).
 */
function arrowDefId(surfaceId: BlockId, fill: string): string {
  const key =
    fill === CONNECTOR_STROKE
      ? ""
      : fill === CONNECTOR_SELECTED_STROKE
        ? "-selected"
        : `-c${fill.replace(/[^a-z0-9]/gi, "")}`;
  return `docblocks-conn-arrow-${surfaceId}${key}`;
}

/** The line's effective width: the 1–4 data attr's clamp stand (the
 * lenient render over the raw write) + the selection's bump. The label
 * chip's frame reads the same stand (the frame stands the line). */
function connectorStrokeWidthOf(attrs: { strokeWidth?: number }, selected: boolean): number {
  const baseWidth = Math.min(
    MAX_STROKE_WIDTH,
    Math.max(MIN_STROKE_WIDTH, Math.round(attrs.strokeWidth ?? DEFAULT_STROKE_WIDTH))
  );
  return selected ? baseWidth + SELECTED_WIDTH_BUMP : baseWidth;
}

/** The connector's effective stroke: the selection's accent wins, the
 *  data color (a hex) next, the token otherwise (the "none" color stands
 *  the token — the line is still drawn, the paint is the theme's). */
function connectorStrokeOf(block: ConnectorBlock, selected: boolean): string {
  const attrs = block.attrs;
  if (selected) return CONNECTOR_SELECTED_STROKE;
  if (attrs === undefined || attrs.strokeColor === undefined || attrs.strokeColor === "none") {
    return CONNECTOR_STROKE;
  }
  return attrs.strokeColor;
}

/** The connector's effective stroke over the themes (the render-time's
 * transform — the data stands the source hex): the dark theme's light
 * fixed `strokeColor` stands the dark corridor's value (the parity with
 * the shape's fill / stroke); the token's stands (the theme's default /
 * the selection's accent) stand pass-through on their own. */
function effectiveConnectorStrokeOf(block: ConnectorBlock, selected: boolean, isDark: boolean): string {
  const stroke = connectorStrokeOf(block, selected);
  return effectiveColorOf(stroke, isDark) ?? stroke;
}

/** The line's own resolved geometry's SEAT (the label's chip / the
 * toolbar's anchor / the label's edit's frame — the line's own vertices'
 * mid, projected onto the drawn line, so the seat never stands off the
 * drawn line): the session's stand (the toolbar's read over the in-flight
 * endpoint / segment sessions, the label's edit over the committed's)
 * keeps the seat live over the line's re-draw. `null` over the
 * unresolvable line (the caller stands its absent's stand). */
function connectorMidOf(
  id: BlockId,
  block: ConnectorBlock,
  children: readonly BlockId[],
  blocks: Record<BlockId, Block>,
  session: CanvasSession
): { x: number; y: number } | null {
  return connectorLineGeometryOf(id, block, children, blocks, session)?.mid ?? null;
}

export { arrowDefId, connectorMidOf, connectorStrokeOf, connectorStrokeWidthOf, effectiveConnectorStrokeOf };
