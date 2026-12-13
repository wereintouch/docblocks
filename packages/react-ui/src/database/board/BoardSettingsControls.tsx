import { useTranslation } from "react-i18next";

import { useId } from "react";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { ChevronLeft, ChevronRight } from "../../shared/ui/icons";
import type { BoardLane, BoardLaneKey, BridgeColumn, NamedViewConfig } from "../bridge";

interface BoardSettingsControlsProps {
  config: NamedViewConfig;
  columns: BridgeColumn[];
  lanes: readonly BoardLane[];
  onChange: (patch: Partial<NamedViewConfig>) => void;
  disabled: boolean;
}

function BoardSettingsControls({ config, columns, lanes, onChange, disabled }: BoardSettingsControlsProps) {
  const { t } = useTranslation("databaseBoard");
  const visibleId = useId();
  const { board } = config;
  const orderedKeys = [
    ...new Set([
      ...board.laneOrder.filter((key) => lanes.some((lane) => lane.key === key)),
      ...lanes.map((lane) => lane.key),
    ]),
  ];
  const orderedLanes = orderedKeys.flatMap((key) => lanes.filter((lane) => lane.key === key));
  const setTitle = (id: string | null) => () => {
    if (board.titleColumnId !== id) onChange({ board: { ...board, titleColumnId: id } });
  };
  const toggleField = (id: string) => () => {
    const fieldIds = board.fieldIds.includes(id)
      ? board.fieldIds.filter((field) => field !== id)
      : [...board.fieldIds, id];
    onChange({ board: { ...board, fieldIds } });
  };
  const toggleLane = (key: BoardLaneKey) => () => {
    const hiddenLanes = board.hiddenLanes.includes(key)
      ? board.hiddenLanes.filter((lane) => lane !== key)
      : [...board.hiddenLanes, key];
    onChange({ board: { ...board, hiddenLanes } });
  };
  const moveLane = (index: number, direction: number) => () => {
    const laneOrder = [...orderedKeys];
    const target = index + direction;
    [laneOrder[index], laneOrder[target]] = [laneOrder[target]!, laneOrder[index]!];
    const missing = board.laneOrder.filter((key) => !orderedKeys.includes(key));
    onChange({ board: { ...board, laneOrder: [...laneOrder, ...missing] } });
  };
  return (
    <>
      <div role="group" aria-label={t("title")} data-slot="docblocks/board-title">
        <span>{t("title")}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-pressed={board.titleColumnId === null}
          className={board.titleColumnId === null ? "bg-accent text-accent-foreground" : undefined}
          onClick={setTitle(null)}
        >
          {t("untitled")}
        </Button>
        {columns.map((column) => (
          <Button
            key={column.id}
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-pressed={board.titleColumnId === column.id}
            className={board.titleColumnId === column.id ? "bg-accent text-accent-foreground" : undefined}
            onClick={setTitle(column.id)}
          >
            {column.name}
          </Button>
        ))}
      </div>
      <div role="group" aria-label={t("fields")} data-slot="docblocks/board-fields">
        <span>{t("fields")}</span>
        {columns.map((column) => (
          <label key={column.id} className="flex items-center gap-2">
            <Checkbox
              disabled={disabled}
              checked={board.fieldIds.includes(column.id)}
              onCheckedChange={toggleField(column.id)}
            />
            {column.name}
          </label>
        ))}
      </div>
      <div role="group" aria-label={t("lanes")} data-slot="docblocks/board-settings-lanes">
        <span>{t("lanes")}</span>
        <span id={visibleId}>{t("visible")}</span>
        {orderedLanes.map((lane, index) => {
          const label = lane.key === null ? t("unassigned") : lane.label;
          return (
            <div
              key={lane.key === null ? "null" : `key:${lane.key}`}
              data-slot="docblocks/board-settings-lane"
              className="flex items-center gap-2"
            >
              <Checkbox
                aria-label={label}
                aria-describedby={visibleId}
                disabled={disabled}
                checked={!board.hiddenLanes.includes(lane.key)}
                onCheckedChange={toggleLane(lane.key)}
              />
              <span>{label}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${t("moveLeft")} ${label}`}
                disabled={disabled || index === 0}
                onClick={moveLane(index, -1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${t("moveRight")} ${label}`}
                disabled={disabled || index === orderedLanes.length - 1}
                onClick={moveLane(index, 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          );
        })}
      </div>
    </>
  );
}

export { BoardSettingsControls };
