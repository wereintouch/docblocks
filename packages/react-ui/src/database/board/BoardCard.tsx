import { motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";

import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import type { BoardCardPlacement, BoardLane, BoardLaneKey, RowWire } from "../bridge";
import { boardDropTarget, boardLaneCards, boardLaneElement, boardLaneEnd } from "./board-drag-target";

interface BoardCardProps {
  context: string;
  row: RowWire;
  laneKey: BoardLaneKey;
  lanes: readonly BoardLane[];
  sorted: boolean;
  canMove: boolean;
  onMove: (to: BoardLaneKey, placement: BoardCardPlacement) => void;
  onOpen: () => void;
  onReveal?: (key: BoardLaneKey) => void;
  children: ReactNode;
}

function BoardCard({
  context,
  row,
  laneKey,
  lanes,
  sorted,
  canMove,
  onMove,
  onOpen,
  onReveal,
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
      className="relative rounded-md border border-border bg-background p-3 shadow-sm"
    >
      <motion.button
        ref={cardRef}
        id={cardId}
        type="button"
        data-slot="docblocks/board-card"
        data-row-id={row.id}
        drag={canMove}
        dragMomentum={false}
        dragElastic={reducedMotion ? false : undefined}
        dragSnapToOrigin
        style={{ touchAction: canMove ? "pan-x pan-y" : undefined }}
        transition={reducedMotion ? { duration: 0 } : undefined}
        aria-description={canMove ? t("drag") : undefined}
        onDragStart={(event) => {
          if (event && "pointerType" in event && event.pointerType !== "mouse") return;
          dragContext.current = context;
          suppressClick.current = true;
        }}
        onDragEnd={(event, info) => {
          const start = dragContext.current;
          dragContext.current = null;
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
        className="block w-full text-left wrap-anywhere"
      >
        {children}
      </motion.button>
      {canMove && (
        <Popover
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
        >
          <PopoverTrigger asChild>
            <button
              data-slot="docblocks/board-move"
              className="mt-2 text-xs text-muted-foreground hover:underline"
              type="button"
              aria-label={t("move")}
              aria-describedby={cardId}
            >
              {t("move")}
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label={t("move")}
            aria-describedby={cardId}
            className="flex max-h-80 w-48 flex-col gap-1 overflow-y-auto p-2"
          >
            {!sorted && (
              <>
                <button type="button" disabled={!neighbors.up} onClick={() => moveAdjacent(-1)}>
                  {t("moveUp")}
                </button>
                <button type="button" disabled={!neighbors.down} onClick={() => moveAdjacent(1)}>
                  {t("moveDown")}
                </button>
              </>
            )}
            {lanes
              .filter((lane) => lane.key !== laneKey)
              .map((lane) => (
                <button
                  key={JSON.stringify(lane.key)}
                  type="button"
                  onClick={() => {
                    const card = cardRef.current;
                    const placement = sorted
                      ? { mode: "keepOrder" as const }
                      : card && boardLaneEnd(card, lane, row.id);
                    if (placement) move(lane.key, placement);
                    else if (card && menuOpen && onReveal) {
                      setMenuContext(null);
                      onReveal(lane.key);
                      boardLaneElement(card, lane.key)?.scrollIntoView?.({ inline: "center", block: "nearest" });
                    }
                  }}
                >
                  {lane.key === null ? t("unassigned") : lane.label}
                </button>
              ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

export { BoardCard };
