/** The canvas view's pointer sessions' shared context: the refs (the
 * session, the last pointer, the card-press flag, the connector press's
 * client point), the deps (the viewport's store, the block map, the doc,
 * the selection, the surfaces, the resize handle's target), and the stand
 * helpers (the center-relative point, the chrome / the page card's
 * containment, the stand item under the cursor, the port-proximity pick).
 * The context is created per render (the handlers stand the render's deps,
 * the parity with the former per-hook closures). */
import type { RefObject } from "react";

import type { Block, BlockId, Doc } from "docblocks-core";

import { snapAnySurfaceEdge, snapEndpointEdge } from "../../canvas";
import type { CanvasViewportState, CanvasViewportStore } from "../../canvas";
import type { SelectionRef } from "../../editor-provider";
import type { CanvasPointerSession, PendingCycleStep } from "./models";

interface CanvasSessionDeps {
  containerRef: RefObject<HTMLDivElement | null>;
  sessionRef: RefObject<CanvasPointerSession | null>;
  lastPointerRef: RefObject<{ x: number; y: number } | null>;
  cardPressRef: RefObject<boolean>;
  connectorPressClientRef: RefObject<{ x: number; y: number } | null>;
  /** The plain repeat press's pending step (the release's apply — the drag
   *  stands the move instead). */
  cycleStepRef: RefObject<PendingCycleStep | null>;
  viewport: CanvasViewportState & { store: CanvasViewportStore };
  spacePan: boolean;
  blocks: Record<BlockId, Block>;
  doc: Doc;
  rootBlockId: BlockId;
  selection: SelectionRef;
  isEditingSurface: (target: EventTarget | null) => boolean;
  surfaces: { id: BlockId; children: BlockId[] }[];
  handleTarget: { id: BlockId; box: { x: number; y: number; w: number; h: number } } | null;
  /** The read-only stand (the view / published's modes): the selection's / the move's / the resize's / the placement's / the connector's sessions stand off — the pan's gesture keeps (the view's gesture, no data). */
  viewMode: boolean;
}

interface CanvasSessionContext extends CanvasSessionDeps {
  /** The press's point in the container's center-relative space (the pan's / the marquee's / the place's start). */
  centerRelativePoint: (event: { clientX: number; clientY: number }) => { x: number; y: number };
  /** The canvas chrome (the toolbar's / the dock's / the palette's zone): the press belongs to the chrome, not the canvas. */
  isChrome: (target: EventTarget | null) => boolean;
  /** The page miniature's card (the content keeps the caret; the card's move stands off the content). */
  isPageCard: (target: EventTarget | null) => boolean;
  edgeAt: (point: { x: number; y: number }) => ReturnType<typeof snapAnySurfaceEdge>;
  connectorBlockAt: (target: EventTarget | null, edge: ReturnType<typeof snapAnySurfaceEdge>) => string | null;
}

function createCanvasSessionContext(deps: CanvasSessionDeps): CanvasSessionContext {
  const centerRelativePoint = (event: { clientX: number; clientY: number }) => {
    const container = deps.containerRef.current;
    if (container === null) return { x: 0, y: 0 };
    const rect = container.getBoundingClientRect();
    return {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
    };
  };

  // The editing surfaces keep the pointer: the canvas-text inners and the
  // page miniature's content (the caret / the text selection).
  const isChrome = (target: EventTarget | null) =>
    target instanceof Element && target.closest('[data-slot="docblocks/canvas-chrome"]') !== null;

  // The page miniature's content keeps the pointer too (no marquee/pen from
  // the page: the page blocks are not canvas items).
  const isPageCard = (target: EventTarget | null) =>
    target instanceof Element && target.closest('[data-slot="docblocks/page-card"]') !== null;

  // Bound endpoints must resolve among the same surface's children.
  const source = deps.viewport.pendingConnector;
  const surface = source === null ? undefined : deps.surfaces.find(({ children }) => children.includes(source));
  const edgeAt = (point: { x: number; y: number }) =>
    surface === undefined ? snapAnySurfaceEdge(deps.doc, point) : snapEndpointEdge(deps.doc, surface.id, point);
  const connectorBlockAt: CanvasSessionContext["connectorBlockAt"] = (target, edge) => {
    if (edge !== null) return edge.blockId;
    const item = target instanceof Element ? target.closest<HTMLElement>('[data-slot="docblocks/canvas-item"]') : null;
    const id = item?.dataset.blockId;
    if (!id || deps.blocks[id]?.type === "connector" || (surface && !surface.children.includes(id))) return null;
    return id;
  };

  return { ...deps, centerRelativePoint, isChrome, isPageCard, edgeAt, connectorBlockAt };
}

export { createCanvasSessionContext };
export type { CanvasSessionContext, CanvasSessionDeps };
