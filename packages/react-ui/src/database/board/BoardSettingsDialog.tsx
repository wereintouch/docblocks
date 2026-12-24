import { useTranslation } from "react-i18next";

import { type SyntheticEvent, useId, useLayoutEffect, useRef, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { stopPropagation } from "../../shared/utils";
import type { BoardLane, BridgeColumn, NamedViewConfig } from "../bridge";
import { BoardSettingsControls } from "./BoardSettingsControls";

interface BoardSettingsDialogProps {
  config: NamedViewConfig;
  columns: BridgeColumn[];
  lanes: readonly BoardLane[];
  onChange: (patch: Partial<NamedViewConfig>) => void;
  disabled: boolean;
  onClose: () => void;
}

function BoardSettingsDialog({ config, columns, lanes, onChange, disabled, onClose }: BoardSettingsDialogProps) {
  const { t } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [initial] = useState(config.board);
  const [board, setBoard] = useState(config.board);
  // Older views have a single field list. Keep the dialog's selection stable when only the face is edited.
  const inherited =
    initial.titleColumnId === null ? initial.fieldIds : [...new Set([initial.titleColumnId, ...initial.fieldIds])];
  const detailFieldIds = board.detailFieldIds ?? inherited;
  const groups = columns.filter((column) => column.refKind === "enum" && !column.refMany && !column.computed);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    return () => dialog.close?.();
  }, []);
  const cancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };
  const apply = () => {
    const titleChanged = board.titleColumnId !== initial.titleColumnId;
    const fieldsChanged = JSON.stringify(board.fieldIds) !== JSON.stringify(initial.fieldIds);
    const detailsChanged = JSON.stringify(detailFieldIds) !== JSON.stringify(initial.detailFieldIds ?? inherited);
    const patch = {
      ...(board.groupColumnId !== initial.groupColumnId && { groupColumnId: board.groupColumnId }),
      ...(titleChanged && { titleColumnId: board.titleColumnId }),
      ...(fieldsChanged && { fieldIds: board.fieldIds }),
      ...((detailsChanged || ((fieldsChanged || titleChanged) && config.board.detailFieldIds === undefined)) && {
        detailFieldIds,
      }),
      ...((board.groupColumnId !== initial.groupColumnId ||
        JSON.stringify(board.laneOrder) !== JSON.stringify(initial.laneOrder)) && { laneOrder: board.laneOrder }),
      ...((board.groupColumnId !== initial.groupColumnId ||
        JSON.stringify(board.hiddenLanes) !== JSON.stringify(initial.hiddenLanes)) && {
        hiddenLanes: board.hiddenLanes,
      }),
    };
    if (Object.keys(patch).length) onChange({ board: { ...config.board, ...patch } });
    onClose();
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      aria-modal="true"
      data-slot="docblocks/board-settings-popover"
      onCancel={cancel}
      onKeyDown={stopPropagation}
      className="
        fixed inset-0 m-auto max-h-[90dvh] w-lg max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border border-border
        bg-popover p-5 text-popover-foreground shadow-lg
        backdrop:bg-black/40
      "
    >
      <h2 id={id} className="text-base font-medium">
        {t("settings")}
      </h2>
      <div className="grid gap-4 py-4 text-sm">
        <div
          role="group"
          aria-label={t("group")}
          data-slot="docblocks/board-group"
          className="grid gap-2 rounded-md border border-border p-3"
        >
          <span className="font-medium">{t("group")}</span>
          <div className="flex flex-wrap gap-1">
            {groups.map((column) => (
              <Button
                key={column.id}
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                data-slot="docblocks/board-group-option"
                aria-pressed={column.id === board.groupColumnId}
                className={column.id === board.groupColumnId ? "bg-accent text-accent-foreground" : undefined}
                onClick={() => {
                  if (column.id !== board.groupColumnId)
                    setBoard({ ...board, groupColumnId: column.id, laneOrder: [], hiddenLanes: [] });
                }}
              >
                {column.name}
              </Button>
            ))}
          </div>
        </div>
        <BoardSettingsControls
          config={{ ...config, board }}
          detailFieldIds={detailFieldIds}
          columns={columns}
          lanes={board.groupColumnId === initial.groupColumnId ? lanes : []}
          disabled={disabled}
          onChange={(patch) => {
            if (patch.board) setBoard(patch.board);
          }}
        />
      </div>
      <footer className="sticky -bottom-5 flex justify-end gap-2 border-t border-border bg-popover py-3">
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {t("close")}
        </Button>
        <Button type="button" size="sm" disabled={disabled} onClick={apply}>
          {databaseT("toolbar.apply")}
        </Button>
      </footer>
    </dialog>
  );
}

export { BoardSettingsDialog };
