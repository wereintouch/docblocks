import { useTranslation } from "react-i18next";

import { type SyntheticEvent, useId, useLayoutEffect, useRef } from "react";

import { Button } from "../../shared/ui";
import { stopPropagation } from "../../shared/utils";
import type { BoardViewPreferences, BridgeColumn, RowWire } from "../bridge";
import { columnDisplayName } from "../grid/system-columns";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { cardValue } from "./card-display";

interface CardProps {
  row: RowWire;
  columns: BridgeColumn[];
  preferences: BoardViewPreferences;
  refs: RefTableDataMap;
}

function BoardCardFace({ row, columns, preferences, refs }: CardProps) {
  const { t, i18n } = useTranslation("databaseBoard");
  const { t: databaseT } = useTranslation("database");
  const title = columns.find((column) => column.id === preferences.titleColumnId);
  const titleError = title !== undefined && row.cellErrors?.[title.id] !== undefined;
  const titleText = title === undefined || titleError ? "" : cardValue(row, title, refs, i18n.language, t);
  const fields = preferences.fieldIds.flatMap((id) => {
    const column = columns.find((item) => item.id === id);
    return column === undefined || column.id === title?.id ? [] : [column];
  });
  return (
    <>
      <span className="block font-medium">{titleText || t("untitled")}</span>
      {titleError && (
        <span role="alert" className="block text-destructive">
          {t("formulaError")}
        </span>
      )}
      {fields.map((column) => (
        <span key={column.id} className="block text-sm">
          <span className="text-muted-foreground">{columnDisplayName(column, databaseT)}: </span>
          {row.cellErrors?.[column.id] !== undefined ? (
            <span role="alert" className="text-destructive">
              {t("formulaError")}
            </span>
          ) : (
            <span>{cardValue(row, column, refs, i18n.language, t) || t("empty")}</span>
          )}
        </span>
      ))}
    </>
  );
}

function BoardRowDialog(props: CardProps & { onClose: () => void }) {
  const { t } = useTranslation("databaseBoard");
  const { t: databaseT, i18n } = useTranslation("database");
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function cancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    props.onClose();
  }
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={id}
      aria-modal="true"
      onCancel={cancel}
      onKeyDown={stopPropagation}
      className="
        fixed inset-0 m-auto max-h-[90dvh] w-lg max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border border-border
        bg-popover p-4 text-popover-foreground shadow-lg
        backdrop:bg-black/40
      "
    >
      <h2 id={id} className="text-base font-medium">
        {t("rowDetails")}
      </h2>
      <dl className="grid gap-2 py-4 text-sm">
        {props.columns.map((column) => (
          <div key={column.id}>
            <dt className="text-muted-foreground">{columnDisplayName(column, databaseT)}</dt>
            <dd>
              {props.row.cellErrors?.[column.id] !== undefined ? (
                <span role="alert" className="text-destructive">
                  {t("formulaError")}
                </span>
              ) : (
                cardValue(props.row, column, props.refs, i18n.language, t) || t("empty")
              )}
            </dd>
          </div>
        ))}
      </dl>
      <Button type="button" onClick={props.onClose}>
        {t("close")}
      </Button>
    </dialog>
  );
}

export { BoardCardFace, BoardRowDialog };
