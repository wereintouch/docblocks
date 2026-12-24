import { useTranslation } from "react-i18next";

import { type MouseEvent, type SyntheticEvent, useId, useLayoutEffect, useRef, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { X } from "../../shared/ui/icons";
import { stopPropagation } from "../../shared/utils";
import { columnAnnotation } from "../bridge";
import type { BoardViewPreferences, BridgeColumn } from "../bridge";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardField } from "./BoardField";
import type { CardRow } from "./card-display";

interface Props {
  row: CardRow;
  columns: BridgeColumn[];
  preferences: Pick<BoardViewPreferences, "titleColumnId" | "fieldIds">;
  refs: RefTableDataMap;
  onClose: () => void;
  autoEdit?: boolean;
  onSave?: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
}
function editable(column: BridgeColumn) {
  return column.system === undefined && column.computed === undefined && columnAnnotation(column).valueInput !== "none";
}
function BoardRowDialog(props: Props) {
  const { t } = useTranslation("databaseBoard");
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const editorRef = useRef<{ flush: () => Promise<boolean> }>(null);
  const latestRevision = useRef<string | undefined>(props.row.revision);
  const title = props.columns.find((column) => column.id === props.preferences.titleColumnId);
  const visible = props.preferences.fieldIds.flatMap((id) => {
    const column = props.columns.find((item) => item.id === id);
    return column && column.id !== title?.id ? [column] : [];
  });
  const shown = title ? [title, ...visible] : visible;
  const hidden = props.columns.filter((column) => !shown.some((item) => item.id === column.id));
  const [edit, setEdit] = useState<{ id: string; revision: string | undefined; toggle?: boolean } | null>(() => {
    if (!props.autoEdit || !props.onSave) return null;
    const first = [...shown, ...hidden].find(editable);
    return first ? { id: first.id, revision: props.row.revision } : null;
  });
  useLayoutEffect(() => {
    latestRevision.current = props.row.revision;
  }, [props.row.revision]);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.open = true;
    dialog.scrollTop = 0;
    const editor = dialog.querySelector<HTMLElement>(
      "[data-slot='docblocks/card-editor'] :is(textarea, input, [role=checkbox], [data-day] button[tabindex='0'])"
    );
    if (editor) editor.focus();
    else dialog.querySelector("h2")?.focus({ preventScroll: true });
    return () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.open = false;
    };
  }, []);
  async function close() {
    if (!editorRef.current || (await editorRef.current.flush())) props.onClose();
  }
  async function switchField(column: BridgeColumn) {
    if (editorRef.current && !(await editorRef.current.flush())) return;
    setEdit({
      id: column.id,
      revision: latestRevision.current,
      toggle: columnAnnotation(column).valueInput === "boolean",
    });
  }
  function cancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    void close();
  }
  function backdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      void close();
  }
  function field(column: BridgeColumn) {
    return (
      <BoardField
        key={column.id}
        column={column}
        row={props.row}
        refs={props.refs}
        edit={edit?.id === column.id ? edit : undefined}
        onSave={
          props.onSave
            ? async (columnId, value, revision) => {
                const next = await props.onSave!(columnId, value, revision);
                latestRevision.current = next;
                return next;
              }
            : undefined
        }
        editorRef={editorRef}
        onCancel={() => {
          setEdit((active) => (active?.id === column.id ? null : active));
        }}
        onEdit={
          props.onSave && editable(column)
            ? () => {
                void switchField(column);
              }
            : undefined
        }
      />
    );
  }
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={id}
      aria-modal="true"
      onCancel={cancel}
      onClick={backdrop}
      onKeyDown={stopPropagation}
      className="
        fixed inset-0 m-auto max-h-[90dvh] w-lg max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border border-border
        bg-popover p-5 text-popover-foreground shadow-lg
        backdrop:bg-black/40
      "
    >
      <header className="flex items-center justify-between gap-4">
        <h2 id={id} tabIndex={-1} className="text-base font-medium outline-none">
          {t("rowDetails")}
        </h2>
        <Button
          size="icon"
          variant="ghost"
          type="button"
          aria-label={t("close")}
          onClick={() => {
            void close();
          }}
          className="rounded p-1 text-muted-foreground"
        >
          <X className="size-4" />
        </Button>
      </header>
      <dl className="grid gap-3 py-4 text-sm">{shown.map(field)}</dl>
      {hidden.length > 0 && (
        <details open={edit !== null && hidden.some((column) => column.id === edit.id)}>
          <summary className="cursor-pointer text-sm text-muted-foreground">{t("hiddenFields")}</summary>
          <dl className="grid gap-3 py-3 text-sm">{hidden.map(field)}</dl>
        </details>
      )}
    </dialog>
  );
}
export { BoardRowDialog };
