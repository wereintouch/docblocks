import { motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "../../shared/ui/cn";
import type { BoardCardPlacement, BoardLane, BoardLaneKey, RowWire } from "../bridge";
import { BoardDragGhost } from "./BoardDragGhost";
import { BoardMoveMenu } from "./BoardMoveMenu";
import { boardDropTarget, boardLaneCards, boardLaneElement, boardLaneEnd } from "./board-drag-target";

interface BoardCardProps {
  context: string;
  row: RowWire;
  laneKey: BoardLaneKey;
  lanes: readonly BoardLane[];
  sorted: boolean;
  canMove: boolean;
  showMove?: boolean;
  onMove: (to: BoardLaneKey, placement: BoardCardPlacement) => void;
  onOpen: () => void;
  onReveal?: (key: BoardLaneKey) => void;
  interactiveFace?: boolean;
  children: ReactNode;
}

function BoardCard({
  context,
  row,
  laneKey,
  lanes,
  sorted,
  canMove,
  showMove = canMove,
  onMove,
  onOpen,
  onReveal,
  interactiveFace,
  children,
}: BoardCardProps) {
  const { t } = useTranslation("databaseBoard");
  const reducedMotion = useReducedMotion();
  const cardId = useId();
  const cardRef = useRef<HTMLButtonElement>(null);
  const dragContext = useRef<string | null>(null);
  const current = useRef({ context, canMove });
  current.current = { context, canMove };
  const suppressClick = useRef(false);
  const ghostStart = useRef<{
    left: number;
    top: number;
    width: number;
    x: number;
    y: number;
    background: string;
  } | null>(null);
  const [ghost, setGhost] = useState<{ left: number; top: number; width: number; background: string } | null>(null);
  const highlightedLane = useRef<HTMLElement | null>(null);
  const clearHighlight = () => {
    highlightedLane.current?.removeAttribute("data-drop-target");
    highlightedLane.current = null;
  };
  useLayoutEffect(
    () => () => {
      clearHighlight();
      dragContext.current = null;
      ghostStart.current = null;
    },
    [context, canMove]
  );
  const [menuContext, setMenuContext] = useState<string | null>(null);
  const [neighbors, setNeighbors] = useState({ up: false, down: false });
  const menuOpen = canMove && menuContext === context;

  function move(to: BoardLaneKey, placement: BoardCardPlacement) {
    if (canMove && menuOpen) onMove(to, placement);
    setMenuContext(null);
  }

  function moveAdjacent(direction: -1 | 1) {
    const card = cardRef.current;
    if (!card) return;
    const lane = boardLaneElement(card, laneKey);
    if (!lane) return;
    const all = boardLaneCards(lane, "");
    const index = all.indexOf(card);
    const anchor = all[index + direction]?.dataset.rowId;
    if (index >= 0 && anchor) move(laneKey, { mode: direction < 0 ? "before" : "after", anchorRowId: anchor });
  }

  return (
    <div
      data-slot="docblocks/board-card-container"
      className="group/board-card relative shrink-0 rounded-md border border-border/70 bg-muted shadow-xs"
    >
      <motion.button
        ref={cardRef}
        id={interactiveFace ? undefined : cardId}
        aria-labelledby={interactiveFace ? cardId : undefined}
        type="button"
        data-slot="docblocks/board-card"
        data-row-id={row.id}
        drag={canMove}
        dragMomentum={false}
        dragElastic={reducedMotion ? false : undefined}
        dragSnapToOrigin
        style={{
          touchAction: canMove ? "pan-x pan-y" : undefined,
          opacity: ghost && dragContext.current === context && canMove ? 0 : undefined,
        }}
        whileDrag={reducedMotion ? undefined : { scale: 1.02 }}
        transition={reducedMotion ? { duration: 0 } : undefined}
        aria-description={canMove ? t("drag") : undefined}
        onDragStart={(event) => {
          if (event && "pointerType" in event && event.pointerType !== "mouse") return;
          dragContext.current = context;
          suppressClick.current = true;
          const container = cardRef.current?.parentElement;
          const rect = container?.getBoundingClientRect();
          if (rect && container && event && "clientX" in event) {
            const background = getComputedStyle(container).backgroundColor;
            ghostStart.current = {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              x: event.clientX,
              y: event.clientY,
              background,
            };
            setGhost({ left: rect.left, top: rect.top, width: rect.width, background });
          }
        }}
        onDrag={(_event, info) => {
          const start = ghostStart.current;
          if (start && dragContext.current === current.current.context && current.current.canMove) {
            setGhost({
              left: start.left + info.point.x - window.scrollX - start.x,
              top: start.top + info.point.y - window.scrollY - start.y,
              width: start.width,
              background: start.background,
            });
            const card = cardRef.current;
            const target =
              card &&
              boardDropTarget(
                card,
                lanes,
                laneKey,
                row.id,
                sorted,
                info.point.x - window.scrollX,
                info.point.y - window.scrollY
              );
            const element = card && target ? boardLaneElement(card, target.key) : undefined;
            if (highlightedLane.current !== element) {
              clearHighlight();
              if (element) {
                element.dataset.dropTarget = "true";
                highlightedLane.current = element;
              }
            }
          }
        }}
        onDragEnd={(event, info) => {
          const start = dragContext.current;
          clearHighlight();
          dragContext.current = null;
          ghostStart.current = null;
          setGhost(null);
          const card = cardRef.current;
          if (!card || !current.current.canMove || start !== current.current.context || event.type === "pointercancel")
            return;
          const target = boardDropTarget(
            card,
            lanes,
            laneKey,
            row.id,
            sorted,
            info.point.x - window.scrollX,
            info.point.y - window.scrollY
          );
          if (target) onMove(target.key, target.placement);
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          onOpen();
        }}
        onPointerDownCapture={(event) => {
          suppressClick.current = false;
          if (event.pointerType !== "mouse") event.stopPropagation();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") suppressClick.current = false;
        }}
        className={cn(
          "block w-full rounded-md text-left wrap-anywhere",
          interactiveFace ? "absolute inset-0" : "p-3",
          !interactiveFace && showMove && "pb-9",
          canMove && "cursor-grab active:cursor-grabbing"
        )}
      >
        {!interactiveFace && children}
      </motion.button>
      {interactiveFace && (
        <div id={cardId} className={cn("pointer-events-none relative p-3 wrap-anywhere", showMove && "pb-9")}>
          {children}
        </div>
      )}
      {ghost && dragContext.current === context && canMove && (
        <BoardDragGhost rect={ghost} background={ghost.background} reducedMotion={!!reducedMotion}>
          {children}
        </BoardDragGhost>
      )}
      {showMove && (
        <BoardMoveMenu
          disabled={!canMove}
          cardId={cardId}
          open={menuOpen}
          onOpenChange={(open) => {
            if (open && cardRef.current) {
              const lane = boardLaneElement(cardRef.current, laneKey);
              const cards = lane ? boardLaneCards(lane, "") : [];
              const index = cards.indexOf(cardRef.current);
              setNeighbors({ up: index > 0, down: index >= 0 && index < cards.length - 1 });
            }
            setMenuContext(open ? context : null);
          }}
          lanes={lanes}
          laneKey={laneKey}
          sorted={sorted}
          neighbors={neighbors}
          onAdjacent={moveAdjacent}
          onLane={(lane) => {
            const card = cardRef.current;
            const placement = sorted ? { mode: "keepOrder" as const } : card && boardLaneEnd(card, lane, row.id);
            if (placement) move(lane.key, placement);
            else if (card && menuOpen && onReveal) {
              setMenuContext(null);
              onReveal(lane.key);
              boardLaneElement(card, lane.key)?.scrollIntoView?.({ inline: "center", block: "nearest" });
            }
          }}
        />
      )}
    </div>
  );
}

export { BoardCard };
