import { useTranslation } from "react-i18next";

import { type Ref, useContext, useRef } from "react";

import { Button } from "../../shared/ui/Button";
import type { BridgeColumn } from "../bridge";
import { GridMentionContext } from "../grid/mention-context";
import { columnDisplayName } from "../grid/system-columns";
import { refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardFieldEditor } from "./BoardFieldEditor";
import { CardValue } from "./CardValue";
import { type CardRow, cardValue } from "./card-display";

interface Props {
  row: CardRow;
  column: BridgeColumn;
  refs: RefTableDataMap;
  edit?: { revision: string | undefined; toggle?: boolean };
  onEdit?: () => void;
  onSave?: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
  onCancel: () => void;
  editorRef: Ref<{ flush: () => Promise<boolean> }>;
}
function BoardField({ row, column, refs, edit, onEdit, onSave, onCancel, editorRef }: Props) {
  const { t, i18n } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const mentionProvider = useContext(GridMentionContext);
  const label = columnDisplayName(column, databaseT);
  const entry = refEntryOf(column);
  const data = entry === undefined ? undefined : refs[refEntryKey(entry)];
  const error = row.cellErrors?.[column.id] !== undefined;
  const value = row.cells[column.id];
  const populated = Array.isArray(value) ? value.length > 0 : !!value;
  const linked = column.refKind === "row" && data?.target && populated;
  const content = <CardValue row={row} column={column} refs={refs} />;
  const fieldRef = useRef<HTMLElement>(null);
  const restore = useRef(false);
  function endEdit() {
    const active = document.activeElement;
    restore.current = active === document.body || !!fieldRef.current?.contains(active);
    onCancel();
  }
  function attachTrigger(button: HTMLButtonElement | null) {
    if (!button || !restore.current) return;
    restore.current = false;
    button.focus({ preventScroll: true });
  }
  function field() {
    if (edit && onSave)
      return (
        <BoardFieldEditor
          column={column}
          toggle={edit.toggle}
          value={value}
          revision={edit.revision}
          label={label}
          refs={data}
          onSave={onSave}
          onCancel={endEdit}
          editorRef={editorRef}
        />
      );
    if (!onEdit || data?.denied || error) return content;
    const display = cardValue(row, column, refs, i18n.language, t, mentionProvider) || t("empty");
    return (
      <>
        {linked && content}
        <Button
          ref={attachTrigger}
          type="button"
          variant="ghost"
          aria-label={`${label}: ${display}`}
          onClick={onEdit}
          className="h-auto min-h-8 w-full justify-start p-1 text-left font-normal wrap-anywhere whitespace-pre-wrap"
        >
          {linked ? databaseT("header.editReference") : content}
        </Button>
      </>
    );
  }
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd ref={fieldRef}>{field()}</dd>
    </div>
  );
}
export { BoardField };
