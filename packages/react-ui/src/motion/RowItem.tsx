/** The motion editor's flat row: a page block as a `Reorder.Item` (the
 *  gutter handle's drag trigger, the indent steps' padding, the
 *  enter/exit geometry, the position-only layout slide). */
import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { memo, useCallback, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { BlockNodeView, FlatBlockView, insertParagraphAfter, useBlockContext } from "../blocks";
import { editorRootOf } from "../editing/dom-offset";
import { parkEditorFocus } from "../editing/page-surface";
import { useDeleteBlock } from "../editing/use-delete-block";
import { useEditorContext } from "../editor-provider";
import { Button } from "../shared/ui/Button";
import { cn } from "../shared/ui/cn";
import { GripVertical, Plus, Trash } from "../shared/ui/icons";
import { ANIMATE, ENTER, EXIT, TEXT_ROW_TYPES, TRANSITION } from "./constants";
import type { RowItemProps } from "./models";

/**
 * One flat row: a page block as a `Reorder.Item`. The drag is pure framer
 * (the row's `dragControls`, started from the gutter handle's pointerdown
 * — the handle is the only drag trigger, so a press without movement
 * stays the plain block selection). Every page row is a drag source: the
 * text types' built-in renderer renders the handle inside its own
 * wrapper, every other row carries the row-level handle. The row's left
 * padding is the `indent`'s per-level steps (a list item's extra step is
 * its marker gutter — the base view's list padding), so the nesting is
 * the data, not a wrapper.
 */
const RowItem = memo(
  function RowItem({
    node,
    layoutSlide,
    isDragged,
    animated,
    previewIndent,
    onDragStart,
    onDragEnd,
    onDragMove,
  }: RowItemProps) {
    const dragControls = useDragControls();
    const rowRef = useRef<HTMLDivElement | null>(null);
    const { t } = useTranslation("blocks");
    const { doc, store, selection: selectionRef, viewMode } = useEditorContext();
    const deleteBlock = useDeleteBlock();
    const blockContext = useBlockContext();
    const isList = node.kind !== undefined;
    // The block view owns content updates. Re-rendering Reorder.Item on a
    // keystroke would make Motion measure the whole group's row geometry.
    const blockType = useStore(store, (state) => state.blocks[node.id]?.type);
    const selected = useStore(
      store,
      (state) => state.selection.kind === "blocks" && state.selection.ids.includes(node.id)
    );
    // The row holding the live text caret (the selection's active end): its
    // position projection must never trail the container. A structural
    // reflow (a deletion above) shrinks the rows' box instantly, while a
    // sliding row holds its caret line below the new bottom edge for the
    // slide's duration — the caret row takes the zero-duration projection
    // instead (it snaps with the layout; the other rows keep the slide).
    const caretRow = useStore(store, (state) => {
      if (!layoutSlide || state.selection.kind !== "text") return false;
      const head = state.selection.to !== null ? state.selection.to : state.selection.from;
      return head.blockId === node.id;
    });
    // The row-level gutter handle: the non-text page rows' drag trigger
    // (the text rows' handle stands inside their own wrapper). The gutter
    // column follows the indent steps only — a list row's marker zone stands
    // in the row's content, so every row of one indent shares the columns.
    const needsRowGutter = blockType !== undefined && !TEXT_ROW_TYPES.has(blockType) && !viewMode;

    /** The gutter handle's pointerdown starts this row's framer drag. */
    const onRowPointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target === null) return;
        if (target.closest('[data-slot="docblocks/gutter"]') === null) return;
        dragControls.start(event);
      },
      [dragControls]
    );

    /** Gutter click: a blocks selection on this row's block (Shift extends from the anchor). */
    const onGutterClick = useCallback(
      (event: ReactMouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        const view = selectionRef.view;
        if (view === null) return;
        const id = node.id;
        const current = view.get();
        if (event.shiftKey && current.kind === "blocks") {
          const siblings = doc.getChildren(blockContext.parentId);
          const anchorIndex = siblings.indexOf(current.anchorId);
          const hereIndex = siblings.indexOf(id);
          // Same parent only; a cross-parent range is a v1.1 feature.
          if (anchorIndex !== -1 && hereIndex !== -1) {
            const [low, high] = anchorIndex <= hereIndex ? [anchorIndex, hereIndex] : [hereIndex, anchorIndex];
            view.set({ kind: "blocks", ids: siblings.slice(low, high + 1), anchorId: current.anchorId });
          } else {
            view.set({ kind: "blocks", ids: [id], anchorId: id });
          }
        } else {
          view.set({ kind: "blocks", ids: [id], anchorId: id });
        }
        // The editor root's focus park (the selection keys' reach): only
        // when the focus stands outside the editor — a focus move over the
        // already-focused page container would blur it and the engine
        // would collapse the selection to the editable's start (a text
        // mapping clobbering the blocks' stand).
        if (rowRef.current !== null) parkEditorFocus(rowRef.current);
      },
      [blockContext, doc, node.id, selectionRef]
    );

    /** Keep a mousedown on the handle from moving the text caret. */
    const onHandleMouseDown = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
    }, []);

    /** Gutter plus: an empty paragraph under this row's block (one transact), the caret at its start. */
    const onGutterPlusClick = useCallback(
      (event: ReactMouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        const id = node.id;
        insertParagraphAfter(doc, id, blockContext.parentId, node.indent, editorRootOf(rowRef.current ?? document));
      },
      [blockContext, doc, node.id, node.indent, rowRef]
    );

    return (
      <Reorder.Item
        as="div"
        ref={rowRef}
        data-slot="docblocks/row"
        // The row-level block anchor (the consumer's navigation over the
        // block id — a table of contents scrolling to a heading): every
        // page row carries it, not only the block wrapper inside.
        data-block-id={node.id}
        data-block-type={blockType}
        data-selected={selected ? "true" : undefined}
        // The divider's row marker: the row's gutter controls center over
        // the row's box (the line's axis) instead of the first line's box.
        data-divider={blockType === "divider" ? "true" : undefined}
        value={node.id}
        // No tabIndex: the row stands inside the page's single editable —
        // a focusable row would stand the mousedown's focus fallback's
        // landing over the button press (the browser focuses the nearest
        // focusable ancestor when the button's focus default is
        // suppressed), and a focus inside the editable seats a caret (the
        // selection's mapping would then clobber the blocks' view). The
        // row's keys stand over the container's focus (or the root's park).
        initial={animated ? ENTER : false}
        animate={ANIMATE}
        exit={EXIT}
        // Per-value: the enter/exit geometry keeps the snappy slide; the
        // layout animation runs the 0.18 s slide only while the slide is
        // armed (a drag in flight, a structural settle) and 0 otherwise —
        // an in-place content change reflows instantly (a zero-duration
        // projection, not a visible slide). The caret's row (the live text
        // selection's active end) is always 0: its caret/placeholder must
        // not trail the document's bounds over the slide (a deletion above
        // shrinks the container instantly — a sliding caret row would carry
        // the caret below the new bottom edge for the slide's duration).
        transition={{
          opacity: TRANSITION,
          height: TRANSITION,
          marginBottom: TRANSITION,
          layout: layoutSlide && !caretRow ? TRANSITION : { duration: 0 },
        }}
        // Position-only, always armed: a size projection would scale a row
        // while its content height settles (the text squashes or stretches).
        layout="position"
        // Framer's own row-wide drag is disarmed: the gutter handle owns
        // the pointer (a row-wide drag would fight the text selection and
        // the cross-drag gestures).
        dragListener={false}
        dragControls={dragControls}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDrag={onDragMove}
        onPointerDown={onRowPointerDown}
        className={cn(needsRowGutter && "group", "outline-none")}
        style={{
          position: "relative",
          // The indent steps, plus the list row's marker zone (the row's
          // first character, right before the text). The in-flight seam
          // candidate (the drag's live preview) replaces the row's own
          // indent for the padding only — the doc stays as it is.
          paddingLeft: `calc(${previewIndent ?? node.indent} * var(--docblocks-nested-indent) + ${isList ? "var(--docblocks-marker-width)" : "0px"})`,
          ...(isDragged ? { zIndex: 30 } : undefined),
        }}
      >
        {needsRowGutter && (
          <Button
            type="button"
            data-slot="docblocks/gutter"
            aria-label={t("row.selectBlock")}
            variant="ghost"
            size="icon"
            contentEditable={false}
            onClick={onGutterClick}
            onMouseDown={onHandleMouseDown}
            // The left edge stands at the row's left step (the indent steps
            // only — the marker zone keeps the row content clear), the grip
            // offset from it as the text rows' own handle (centered on the
            // row's first line).
            className={cn(
              "absolute top-[calc((var(--docblocks-line-box-height)-var(--docblocks-gutter-size))/2)]",
              "cursor-pointer rounded-full opacity-0 group-hover:opacity-100",
              "text-(--docblocks-gutter-color)",
              "size-5",
              selected && "opacity-100"
            )}
            style={{
              left: `calc(${previewIndent ?? node.indent} * var(--docblocks-nested-indent) + var(--docblocks-gutter-left))`,
            }}
          >
            <GripVertical />
          </Button>
        )}
        {needsRowGutter && (
          <Button
            type="button"
            data-slot="docblocks/gutter-plus"
            aria-label={t("row.addBlockBelow")}
            variant="ghost"
            size="icon"
            onClick={onGutterPlusClick}
            onMouseDown={onHandleMouseDown}
            // The band's plus slot: one slot right of the grip (the grip's
            // size + the band's gap), on the row's indent step as the grip.
            className={cn(
              "absolute top-[calc((var(--docblocks-line-box-height)-var(--docblocks-gutter-plus-size))/2)]",
              "cursor-pointer rounded-full opacity-0 group-hover:opacity-100",
              "text-(--docblocks-gutter-color)",
              "size-5",
              selected && "opacity-100"
            )}
            style={{
              left: `calc(
                ${previewIndent ?? node.indent} * var(--docblocks-nested-indent) +
                var(--docblocks-gutter-left) + var(--docblocks-gutter-size) + var(--docblocks-gutter-gap)
              )`,
            }}
          >
            <Plus />
          </Button>
        )}
        {/* The row's delete affordance: the hover's trash icon at the row's
            right edge (centered on the first line, as the grip). The click
            is a true deletion — the Delete key's image special case (the
            in-place conversion) stands for the key gesture only. */}
        {needsRowGutter && (
          <Button
            type="button"
            data-slot="docblocks/gutter-delete"
            aria-label={t("row.deleteBlock")}
            variant="ghost"
            size="icon"
            onClick={(event) => deleteBlock(event.currentTarget, node.id)}
            onMouseDown={onHandleMouseDown}
            // The delete icon stands at the row's right edge, the same
            // offset from the block content as the grip (the gutter's
            // left offset, mirrored to the right).
            className={cn(
              "absolute top-[calc((var(--docblocks-line-box-height)-var(--docblocks-gutter-size))/2)]",
              "cursor-pointer rounded-full opacity-0 group-hover:opacity-100",
              "text-(--docblocks-gutter-color)",
              "size-5",
              selected && "opacity-100"
            )}
            style={{ right: "var(--docblocks-gutter-left)" }}
          >
            <Trash />
          </Button>
        )}
        <BlockNodeView node={node} flat renderBlock={FlatBlockView} />
      </Reorder.Item>
    );
  },
  (prev, next) =>
    prev.node === next.node &&
    prev.layoutSlide === next.layoutSlide &&
    prev.isDragged === next.isDragged &&
    prev.previewIndent === next.previewIndent
);

export { RowItem };
