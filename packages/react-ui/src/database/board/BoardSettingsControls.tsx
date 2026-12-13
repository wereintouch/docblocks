import { Reorder } from "framer-motion";
import { useTranslation } from "react-i18next";

import { useId } from "react";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import type { BoardLane, BoardLaneKey, BridgeColumn, NamedViewConfig } from "../bridge";
import { BoardSettingsLane } from "./BoardSettingsLane";

interface BoardSettingsControlsProps {
  config: NamedViewConfig;
  detailFieldIds: string[];
  columns: BridgeColumn[];
  lanes: readonly BoardLane[];
  onChange: (patch: Partial<NamedViewConfig>) => void;
  disabled: boolean;
}

function BoardSettingsControls({
  config,
  detailFieldIds,
  columns,
  lanes,
  onChange,
  disabled,
}: BoardSettingsControlsProps) {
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
  function fieldList(details: boolean) {
    const ids = details ? detailFieldIds : board.fieldIds;
    const label = t(details ? "detailFields" : "fields");
    return (
      <div
        role="group"
        aria-label={label}
        data-slot={details ? "docblocks/board-detail-fields" : "docblocks/board-fields"}
        className="grid min-w-0 content-start gap-2"
      >
        <span className="font-medium">{label}</span>
        {columns.map(({ id, name }) => {
          const title = !details && board.titleColumnId === id;
          const selected = ids.includes(id);
          return (
            <label key={id} className="flex min-w-0 items-center gap-2">
              <Checkbox
                disabled={disabled || title}
                checked={title || selected}
                onCheckedChange={() => {
                  const next = selected ? ids.filter((field) => field !== id) : [...ids, id];
                  onChange({ board: { ...board, [details ? "detailFieldIds" : "fieldIds"]: next } });
                }}
              />
              <span className="truncate" title={name}>
                {name}
              </span>
            </label>
          );
        })}
      </div>
    );
  }
  const toggleLane = (key: BoardLaneKey) => () => {
    const hiddenLanes = board.hiddenLanes.includes(key)
      ? board.hiddenLanes.filter((lane) => lane !== key)
      : [...board.hiddenLanes, key];
    onChange({ board: { ...board, hiddenLanes } });
  };
  const reorder = (laneOrder: BoardLaneKey[]) => {
    const missing = board.laneOrder.filter((key) => !orderedKeys.includes(key));
    onChange({ board: { ...board, laneOrder: [...laneOrder, ...missing] } });
  };
  const moveLane = (key: BoardLaneKey, direction: number) => {
    const index = orderedKeys.indexOf(key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= orderedKeys.length) return;
    const order = [...orderedKeys];
    [order[index], order[target]] = [order[target]!, order[index]!];
    reorder(order);
  };
  return (
    <>
      <div
        role="group"
        aria-label={t("title")}
        data-slot="docblocks/board-title"
        className="flex flex-wrap gap-1 rounded-md border border-border p-3"
      >
        <span className="w-full font-medium">{t("title")}</span>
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
      <div className="grid grid-cols-2 gap-4 rounded-md border border-border p-3">
        {fieldList(false)}
        {fieldList(true)}
      </div>
      <div
        role="group"
        aria-label={t("lanes")}
        data-slot="docblocks/board-settings-lanes"
        className="grid gap-2 rounded-md border border-border p-3"
      >
        <span className="font-medium">{t("lanes")}</span>
        <span id={visibleId}>{t("visible")}</span>
        <Reorder.Group as="div" axis="y" values={orderedKeys} onReorder={reorder} className="flex flex-col gap-0.5">
          {orderedLanes.map((lane) => (
            <BoardSettingsLane
              key={JSON.stringify(lane.key)}
              lane={lane}
              hidden={board.hiddenLanes.includes(lane.key)}
              disabled={disabled}
              visibleId={visibleId}
              onToggle={toggleLane(lane.key)}
              onMove={moveLane}
            />
          ))}
        </Reorder.Group>
      </div>
    </>
  );
}

export { BoardSettingsControls };
