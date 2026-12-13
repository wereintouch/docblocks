import { useTranslation } from "react-i18next";

import { type Ref, useImperativeHandle } from "react";

import { Button, Input } from "../../shared/ui";
import { BareSelect } from "../../shared/ui/BareSelect";
import { columnAnnotation } from "../bridge";
import type { BridgeColumn } from "../bridge";
import type { RefTableData } from "../grid/use-ref-tables";
import { useBoardFieldSave } from "./use-board-field-save";

interface Props {
  column: BridgeColumn;
  value: unknown;
  revision: string | undefined;
  label: string;
  refs?: RefTableData;
  onSave: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
  onCancel: () => void;
  editorRef: Ref<{ flush: () => Promise<boolean> }>;
}

function BoardFieldEditor({ column, value, revision, label, refs, onSave, onCancel, editorRef }: Props) {
  const { t } = useTranslation("databaseBoard");
  const kind = columnAnnotation(column).valueInput;
  const isRef = column.refKind !== undefined;
  const unavailable = isRef && (refs === undefined || refs.loading === true || refs.approval?.aborted === true);
  const { draft, selected, error, setDraft, setSelected, flush } = useBoardFieldSave({
    column,
    value,
    revision,
    unavailable,
    onSave,
  });
  useImperativeHandle(editorRef, () => ({ flush }));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void flush();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Tab") {
          if (event.key === "Enter") event.preventDefault();
          void flush();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) void flush();
      }}
      className="space-y-2"
    >
      {isRef ? (
        <BareSelect
          autoFocus
          aria-label={label}
          multiple={column.refMany}
          disabled={unavailable}
          value={column.refMany ? selected : (selected[0] ?? "")}
          onChange={(event) =>
            setSelected(Array.from(event.currentTarget.selectedOptions, (option) => option.value).filter(Boolean))
          }
          className={column.refMany ? "h-32 w-full" : "w-full"}
        >
          {!column.refMany && <option value="">{t("empty")}</option>}
          {refs?.rowIds.map((id) => (
            <option key={id} value={id}>
              {refs.displays[id] || t("unavailable")}
            </option>
          ))}
        </BareSelect>
      ) : kind === "boolean" ? (
        <BareSelect
          autoFocus
          aria-label={label}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          className="w-full"
        >
          <option value="">{t("empty")}</option>
          <option value="true">{t("yes")}</option>
          <option value="false">{t("no")}</option>
        </BareSelect>
      ) : (
        <Input
          autoFocus
          aria-label={label}
          type={kind === "date" ? "date" : kind === "datetime" ? "datetime-local" : "text"}
          step={kind === "datetime" ? "0.001" : undefined}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {t("fieldError")}
        </p>
      )}
      {unavailable && <p role="alert">{t("unavailable")}</p>}
      {error && (
        <Button type="button" onClick={onCancel}>
          {t("cancel")}
        </Button>
      )}
    </form>
  );
}
export { BoardFieldEditor };
