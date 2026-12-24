import { useTranslation } from "react-i18next";

import { type FocusEvent, type KeyboardEvent, type Ref, useImperativeHandle } from "react";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { type BridgeColumn, columnAnnotation } from "../bridge";
import { CellEditInput } from "../grid/cells/CellEditInput";
import { CellTextarea } from "../grid/cells/CellTextarea";
import { numberInputRulesOf } from "../grid/cells/number-input";
import type { RefTableData } from "../grid/use-ref-tables";
import { CardDatePicker } from "./CardDatePicker";
import { CardReferencePicker } from "./CardReferencePicker";
import { useBoardFieldSave } from "./use-board-field-save";

interface Props {
  column: BridgeColumn;
  value: unknown;
  revision: string | undefined;
  toggle?: boolean;
  label: string;
  refs?: RefTableData;
  onSave: (columnId: string, value: unknown, revision: string) => Promise<string | undefined>;
  onCancel: () => void;
  editorRef: Ref<{ flush: () => Promise<boolean> }>;
}

function BoardFieldEditor({ column, value, revision, toggle, label, refs, onSave, onCancel, editorRef }: Props) {
  const { t } = useTranslation("databaseBoard");
  const kind = columnAnnotation(column).valueInput;
  const unavailable = !!column.refKind && (!refs || !!refs.loading || !!refs.approval?.aborted);
  const { draft, selected, error, setDraft, setSelected, flush } = useBoardFieldSave({
    column,
    value,
    revision,
    toggle,
    unavailable,
    approval: refs?.approval,
    onSave,
  });
  useImperativeHandle(editorRef, () => ({ flush }));
  async function finish() {
    if (await flush()) onCancel();
  }
  function leave(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) void flush();
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey) return;
    if ((event.target as HTMLElement).closest("button, [role=button]")) return;
    event.preventDefault();
    void flush();
  }
  const changeText = (event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.currentTarget.value);
  const changeBoolean = (checked: boolean | "indeterminate") => setDraft(String(checked === true));
  const clear = () => setDraft("");
  const save = () => void flush();
  function control() {
    if (unavailable) return <span role="alert">{t("unavailable")}</span>;
    if (column.refKind && refs)
      return (
        <div className="rounded-md border border-border bg-popover p-2 shadow-md">
          <CardReferencePicker
            column={column}
            data={refs}
            selected={selected}
            setSelected={setSelected}
            onPick={finish}
          />
        </div>
      );
    if (kind === "date" || kind === "datetime")
      return <CardDatePicker draft={draft} withTime={kind === "datetime"} onChange={setDraft} onPick={finish} />;
    if (kind === "boolean")
      return (
        <div className="flex items-center gap-2 px-1">
          <Checkbox autoFocus aria-label={label} checked={draft === "true"} onCheckedChange={changeBoolean} />
          <Button size="sm" variant="ghost" onClick={clear}>
            {t("common:clear")}
          </Button>
        </div>
      );
    if (kind === "number")
      return (
        <CellEditInput
          label={label}
          draft={draft}
          rules={numberInputRulesOf(column)}
          onDraftChange={setDraft}
          onEnd={save}
          alignRight
        />
      );
    return <CellTextarea autoFocus aria-label={label} value={draft} onChange={changeText} />;
  }
  return (
    <div
      data-slot="docblocks/card-editor"
      role="group"
      aria-label={column.refKind || kind === "date" || kind === "datetime" ? label : undefined}
      onKeyDown={keyDown}
      onBlur={leave}
      className="space-y-2"
    >
      {control()}
      {error && (
        <p role="alert" className="text-destructive">
          {t("fieldError")}
        </p>
      )}
      {(error || unavailable) && <Button onClick={onCancel}>{t("cancel")}</Button>}
    </div>
  );
}
export { BoardFieldEditor };
