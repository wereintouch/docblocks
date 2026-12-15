import { useTranslation } from "react-i18next";

import type { Ref } from "react";

import { Button } from "../../shared/ui/Button";
import type { BridgeColumn } from "../bridge";
import { RowLinkChips } from "../grid/cells/RowLinkChips";
import { columnDisplayName } from "../grid/system-columns";
import { refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardFieldEditor } from "./BoardFieldEditor";
import { type CardRow, cardValue } from "./card-display";

interface Props {
  row: CardRow;
  column: BridgeColumn;
  refs: RefTableDataMap;
  editing: boolean;
  revision: string | undefined;
  onEdit?: () => void;
  onSave?: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
  onCancel: () => void;
  editorRef: Ref<{ flush: () => Promise<boolean> }>;
}
function BoardField({ row, column, refs, editing, revision, onEdit, onSave, onCancel, editorRef }: Props) {
  const { t, i18n } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const label = columnDisplayName(column, databaseT);
  const entry = refEntryOf(column);
  const data = entry === undefined ? undefined : refs[refEntryKey(entry)];
  const error = row.cellErrors?.[column.id] !== undefined;
  const display = error ? t("formulaError") : cardValue(row, column, refs, i18n.language, t) || t("empty");
  const value = row.cells[column.id];
  const populated = Array.isArray(value) ? value.length > 0 : !!value;
  const linked = column.refKind === "row" && !error && !editing && data?.target && populated;
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        {linked && (
          <RowLinkChips column={column} data={data} value={row.cells[column.id]} fallback={t("unavailable")} />
        )}
        {editing && onSave ? (
          <BoardFieldEditor
            column={column}
            value={row.cells[column.id]}
            revision={revision}
            label={label}
            refs={data}
            onSave={onSave}
            onCancel={onCancel}
            editorRef={editorRef}
          />
        ) : onEdit && !data?.denied ? (
          <Button
            type="button"
            variant="ghost"
            aria-label={`${label}: ${display}`}
            onClick={onEdit}
            className="h-auto w-full justify-start p-1 text-left wrap-anywhere whitespace-pre-wrap"
          >
            {linked ? databaseT("header.editReference") : display}
          </Button>
        ) : linked ? null : (
          <span role={error ? "alert" : undefined}>{display}</span>
        )}
      </dd>
    </div>
  );
}
export { BoardField };
