/** The column manager's row: the grip (the drag's / the arrows' move),
 * the label, the pin / unpin's action, and the visibility's checkbox.
 * A system column's row in the unfrozen list stands the move off (the
 * tail is pinned); inside the frozen group every column moves. */
import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { cn } from "../../shared/ui/cn";
import { GripVertical, Pin, PinOff } from "../../shared/ui/icons";
import type { BridgeColumn } from "../bridge";
import { columnDisplayName } from "./system-columns";

interface ColumnRowProps {
  column: BridgeColumn;
  hidden: boolean;
  hideDisabled: boolean;
  /** The system column's stand in the unfrozen list: the order's move /
   *  drag are off (the tail is pinned). Inside the frozen group every
   *  column moves. */
  pinned: boolean;
  /** The row stands in the frozen list (the unpin action's stand). */
  frozen: boolean;
  onToggle: (columnId: string) => void;
  onPinToggle: (columnId: string) => void;
  onMove: (columnId: string, delta: number) => void;
  onDragEnd: (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => void;
}

function ColumnRow({
  column,
  hidden,
  hideDisabled,
  pinned,
  frozen,
  onToggle,
  onPinToggle,
  onMove,
  onDragEnd,
}: ColumnRowProps) {
  const { t } = useTranslation("database");
  const label = columnDisplayName(column, t);
  const dragControls = useDragControls();
  const onGripPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pinned || event.button !== 0) return;
    dragControls.start(event);
  };
  const onGripKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (pinned) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    onMove(column.id, event.key === "ArrowUp" ? -1 : 1);
  };
  const onVisibilityChange = () => onToggle(column.id);
  // The release's commit input (the pointer's true's release position's
  // stand over the drag's tracked position's stand — the framer's rAF's
  // tick lags over the slow engine's input's batching).
  const onReorderEnd = (event: PointerEvent | MouseEvent | TouchEvent) => onDragEnd(column.id, event);

  return (
    <Reorder.Item
      as="div"
      value={column.id}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onReorderEnd}
      className="flex items-center gap-1 rounded-sm px-1 py-0.5 text-sm"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/database-column-move"
        data-column-id={column.id}
        data-pinned={pinned ? "true" : undefined}
        aria-label={t("columns.move", { name: label })}
        aria-disabled={pinned ? true : undefined}
        disabled={pinned}
        className={cn(
          "size-6 shrink-0 text-muted-foreground",
          pinned ? "cursor-default opacity-40" : "cursor-grab active:cursor-grabbing"
        )}
        onPointerDown={onGripPointerDown}
        onKeyDown={onGripKeyDown}
      >
        <GripVertical className="size-3.5" />
      </Button>
      <span className={cn("min-w-0 flex-1 truncate px-1", hidden && "text-muted-foreground")}>{label}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/database-column-pin"
        data-column-id={column.id}
        data-pinned={frozen ? "true" : undefined}
        aria-label={frozen ? t("columns.unpin", { name: label }) : t("columns.pin", { name: label })}
        title={frozen ? t("columns.unpin", { name: label }) : t("columns.pin", { name: label })}
        className="size-6 shrink-0 text-muted-foreground"
        onClick={() => onPinToggle(column.id)}
      >
        {frozen ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
      </Button>
      <Checkbox
        data-slot="docblocks/database-column-visibility"
        data-column-id={column.id}
        aria-label={t("columns.visibility", { name: label })}
        checked={!hidden}
        disabled={hideDisabled}
        onCheckedChange={onVisibilityChange}
      />
    </Reorder.Item>
  );
}

export { ColumnRow };
