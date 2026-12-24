import { useTranslation } from "react-i18next";

import { useState } from "react";

import { Button } from "../../shared/ui/Button";
import type { BoardLane, BridgeColumn, NamedViewConfig } from "../bridge";
import { BoardSettingsDialog } from "./BoardSettingsDialog";

interface BoardSettingsProps {
  config: NamedViewConfig;
  columns: BridgeColumn[];
  lanes: readonly BoardLane[];
  onChange: (patch: Partial<NamedViewConfig>) => void;
  disabled: boolean;
}

function BoardSettings({ config, columns, lanes, onChange, disabled }: BoardSettingsProps) {
  const { t } = useTranslation("databaseBoard");
  const [open, setOpen] = useState(false);
  const groups = columns.filter((column) => column.refKind === "enum" && !column.refMany && !column.computed);
  const grouped = groups.some((column) => column.id === config.board.groupColumnId);
  const setGrid = () => {
    if (config.kind !== "grid") onChange({ kind: "grid" });
  };
  const setKanban = () => {
    if (config.kind !== "kanban") onChange({ kind: "kanban" });
  };
  const chooseGroup = (id: string) => () => {
    if (id !== config.board.groupColumnId) {
      onChange({ board: { ...config.board, groupColumnId: id, laneOrder: [], hiddenLanes: [] } });
    }
  };
  const groupButtons = groups.map((column) => (
    <Button
      key={column.id}
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      data-slot="docblocks/board-group-option"
      aria-pressed={column.id === config.board.groupColumnId}
      className={column.id === config.board.groupColumnId ? "bg-accent text-accent-foreground" : undefined}
      onClick={chooseGroup(column.id)}
    >
      {column.name}
    </Button>
  ));

  return (
    <div data-slot="docblocks/board-settings">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-slot="docblocks/board-grid"
        disabled={disabled}
        aria-pressed={config.kind === "grid"}
        className={config.kind === "grid" ? "bg-accent text-accent-foreground" : undefined}
        onClick={setGrid}
      >
        {t("grid")}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-slot="docblocks/board-kanban"
        disabled={disabled}
        aria-pressed={config.kind === "kanban"}
        className={config.kind === "kanban" ? "bg-accent text-accent-foreground" : undefined}
        onClick={setKanban}
      >
        {t("kanban")}
      </Button>
      {config.kind === "kanban" && !grouped && (
        <div data-slot="docblocks/board-choose-group">
          <span>{t(groups.length ? "chooseGroup" : "noGroups")}</span>
          {groupButtons}
        </div>
      )}
      {config.kind === "kanban" && grouped && (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            data-slot="docblocks/board-settings-trigger"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            {t("settings")}
          </Button>
          {open && (
            <BoardSettingsDialog
              config={config}
              columns={columns}
              lanes={lanes}
              onChange={onChange}
              disabled={disabled}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      )}
    </div>
  );
}

export { BoardSettings };
export type { BoardSettingsProps };
