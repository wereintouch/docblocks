import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import type { BoardLane, BoardLaneKey } from "../bridge";

interface BoardMoveMenuProps {
  cardId: string;
  open: boolean;
  disabled: boolean;
  onOpenChange: (open: boolean) => void;
  lanes: readonly BoardLane[];
  laneKey: BoardLaneKey;
  sorted: boolean;
  neighbors: { up: boolean; down: boolean };
  onAdjacent: (direction: -1 | 1) => void;
  onLane: (lane: BoardLane) => void;
}

function BoardMoveMenu({
  cardId,
  open,
  disabled,
  onOpenChange,
  lanes,
  laneKey,
  sorted,
  neighbors,
  onAdjacent,
  onLane,
}: BoardMoveMenuProps) {
  const { t } = useTranslation("databaseBoard");
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          data-slot="docblocks/board-move"
          disabled={disabled}
          className="
            absolute bottom-1.5 left-2 h-6 px-1 text-xs text-muted-foreground opacity-0 transition-none
            group-hover/board-card:opacity-100
            hover:underline
            focus-visible:opacity-100
            disabled:opacity-0
            data-[state=open]:opacity-100
            any-pointer-coarse:opacity-100
            [@media(hover:none)]:opacity-100
          "
          type="button"
          aria-label={t("move")}
          aria-describedby={cardId}
        >
          {t("move")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("move")}
        aria-describedby={cardId}
        className="flex max-h-80 w-48 flex-col gap-1 overflow-y-auto p-2"
      >
        {!sorted && (
          <div role="group" className="flex flex-col gap-1 border-b border-border pb-1">
            <Button
              size="sm"
              variant="ghost"
              className="justify-start"
              type="button"
              disabled={!neighbors.up}
              onClick={() => onAdjacent(-1)}
            >
              {t("moveUp")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              disabled={!neighbors.down}
              onClick={() => onAdjacent(1)}
              className="justify-start"
            >
              {t("moveDown")}
            </Button>
          </div>
        )}
        <div role="group" className="flex flex-col gap-1">
          {lanes.map((lane) => (
            <Button
              size="sm"
              variant="ghost"
              key={JSON.stringify(lane.key)}
              type="button"
              disabled={lane.key === laneKey}
              onClick={() => onLane(lane)}
              className={
                lane.key === laneKey
                  ? "justify-start bg-accent text-accent-foreground disabled:opacity-100"
                  : "justify-start"
              }
            >
              {lane.color && (
                <span
                  aria-hidden="true"
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: lane.color }}
                />
              )}
              {lane.key === null ? t("unassigned") : lane.label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { BoardMoveMenu };
