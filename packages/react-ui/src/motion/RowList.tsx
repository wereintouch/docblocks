import { AnimatePresence, Reorder } from "framer-motion";
import { createPortal } from "react-dom";

import { type RefObject, memo, useMemo, useRef, useState } from "react";

import type { BlockId } from "docblocks-core";

import type { FlatNode } from "../blocks";
import { useEditorContext } from "../editor-provider";
import { RowOverlayContext } from "../shared/providers/row-overlay-context";
import { PageRow } from "./PageRow";
import { RowItem } from "./RowItem";
import { useRowBand } from "./use-row-band";

const LARGE_PAGE_ROWS = 500;

interface RowListProps {
  order: BlockId[];
  nodesById: Map<BlockId, FlatNode>;
  layoutSlide: boolean;
  draggingKey: BlockId | null;
  previewIndent: number | null;
  enterGate: RefObject<boolean>;
  onReorder: (next: BlockId[]) => void;
  onDragStart: (id: BlockId) => void;
  onDragMove: (id: BlockId, event: PointerEvent | MouseEvent | TouchEvent) => void;
  onDragEnd: (id: BlockId, event: PointerEvent | MouseEvent | TouchEvent) => void;
}

/** A paste or sync can grow a mounted page. Retain the existing keyed rows
 * so the browser's selection, local drafts and open dialogs survive. Only
 * new rows use gutter overlays from then on, even after a collapse. */
function useRetainedRows(order: BlockId[]) {
  const [previous, setPrevious] = useState(order);
  const [retained, setRetained] = useState<Set<BlockId> | null>(() =>
    order.length >= LARGE_PAGE_ROWS ? new Set() : null
  );
  if (retained === null && order !== previous) {
    if (order.length >= LARGE_PAGE_ROWS) setRetained(new Set(previous));
    else setPrevious(order);
  }
  return retained;
}

function item(props: RowListProps, node: FlatNode, overlay: boolean) {
  const { draggingKey, previewIndent, layoutSlide, enterGate, onDragStart, onDragEnd, onDragMove } = props;
  const { id } = node;
  return (
    <RowItem
      key={id}
      node={node}
      overlay={overlay}
      layoutSlide={!overlay && layoutSlide}
      isDragged={id === draggingKey}
      animated={!overlay && enterGate.current}
      previewIndent={id === draggingKey ? previewIndent : null}
      onDragStart={() => onDragStart(id)}
      onDragMove={(event) => onDragMove(id, event)}
      onDragEnd={(event) => onDragEnd(id, event)}
    />
  );
}

/** Render the flat sequence in reading order. An initially large page skips
 * enter and exit animations. Scrolling only updates the separate portals. */
function pageContent(props: RowListProps, retained: Set<BlockId> | null) {
  const { order, nodesById, draggingKey, previewIndent } = props;
  const rows = order.map((id) => {
    const node = nodesById.get(id);
    if (!node) return null;
    if (retained === null || retained.has(id)) return item(props, node, false);
    return <PageRow key={id} node={node} preview={id === draggingKey ? previewIndent : null} />;
  });
  if (retained?.size === 0) return rows;
  return (
    <AnimatePresence initial={false} mode="sync">
      {rows}
    </AnimatePresence>
  );
}

/** The group measures only active drag targets. Map the dragged row's new
 * neighbor back to the full sequence before the normal subtree commit. */
const RowList = memo(function RowList(props: RowListProps) {
  const { order, nodesById, draggingKey, onReorder } = props;
  const { viewMode, scrollContainer } = useEditorContext();
  const groupRef = useRef<HTMLDivElement>(null);
  const retained = useRetainedRows(order);
  const band = useRowBand(groupRef, order, scrollContainer, viewMode || retained === null, draggingKey);
  const content = useMemo(() => pageContent(props, retained), [props, retained]);
  const active = retained === null ? order : order.filter((id) => retained.has(id) || band.has(id));
  function reorder(next: BlockId[]) {
    if (retained === null) return onReorder(next);
    if (draggingKey === null) return;
    const from = order.indexOf(draggingKey);
    const target = active[next.indexOf(draggingKey)];
    if (from < 0 || target === undefined) return;
    const full = [...order];
    full.splice(from, 1);
    full.splice(order.indexOf(target), 0, draggingKey);
    onReorder(full);
  }
  const controls =
    band.size === 0
      ? null
      : active.map((id) => {
          const target = band.get(id);
          const node = nodesById.get(id);
          if (!node || !target) return null;
          return createPortal(item(props, node, true), target, id);
        });
  return (
    <Reorder.Group
      ref={groupRef}
      as="div"
      data-slot="docblocks/rows"
      data-windowed-gutters={retained ? "" : undefined}
      axis="y"
      values={active}
      onReorder={reorder}
    >
      <RowOverlayContext.Provider value={false}>{content}</RowOverlayContext.Provider>
      {controls}
    </Reorder.Group>
  );
});

export { RowList };
