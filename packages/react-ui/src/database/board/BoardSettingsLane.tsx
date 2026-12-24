import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { GripVertical } from "../../shared/ui/icons";
import type { BoardLane, BoardLaneKey } from "../bridge";

interface BoardSettingsLaneProps {
  lane: BoardLane;
  hidden: boolean;
  disabled: boolean;
  visibleId: string;
  onToggle: () => void;
  onMove: (key: BoardLaneKey, delta: number) => void;
}

function BoardSettingsLane({ lane, hidden, disabled, visibleId, onToggle, onMove }: BoardSettingsLaneProps) {
  const { t } = useTranslation("databaseBoard");
  const controls = useDragControls();
  const label = lane.key === null ? t("unassigned") : lane.label;
  return (
    <Reorder.Item
      as="div"
      value={lane.key}
      dragListener={false}
      dragControls={controls}
      data-slot="docblocks/board-settings-lane"
      className="flex items-center gap-2"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        data-slot="docblocks/board-lane-move"
        aria-label={`${t("reorderLane")} ${label}`}
        className="size-6 shrink-0 cursor-grab active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button === 0) controls.start(event);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.stopPropagation();
          onMove(lane.key, event.key === "ArrowUp" ? -1 : 1);
        }}
      >
        <GripVertical className="size-3.5" />
      </Button>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Checkbox
        aria-label={label}
        aria-describedby={visibleId}
        disabled={disabled}
        checked={!hidden}
        onCheckedChange={onToggle}
      />
    </Reorder.Item>
  );
}

export { BoardSettingsLane };
