import { useTranslation } from "react-i18next";

import { type ChangeEvent, type SyntheticEvent, useId, useLayoutEffect, useRef } from "react";

import { BareSelect, Button, Input } from "../../../shared/ui";
import { stopPropagation } from "../../../shared/utils";
import type { ConversionsExtension } from "../../bridge";
import { ConversionPreviewPanel } from "./ConversionPreviewPanel";
import { conversionSource, conversionTargetKey, conversionTypeLabel } from "./conversion-targets";
import { type ConversionDialogProps, useConversionDialog } from "./use-conversion-dialog";

const EXTENSION_IDS = new WeakMap<ConversionsExtension, number>();
let nextExtensionId = 0;

function extensionId(extension: ConversionsExtension): number {
  const existing = EXTENSION_IDS.get(extension);
  if (existing !== undefined) return existing;
  const id = nextExtensionId++;
  EXTENSION_IDS.set(extension, id);
  return id;
}

function ConversionDialogSession(props: ConversionDialogProps) {
  const { t } = useTranslation("database");
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const editor = useConversionDialog(props);
  const { source, options, selection, selected, needsTimezone, check, preview, applying } = editor;
  const targets = options.kind === "ready" ? options.options : [];
  const hasTargets = targets.some(({ policy }) => policy === "strict");
  const loading = source !== "" && options.kind === "loading";
  const unavailable = !source || (options.kind === "ready" && !hasTargets);
  const formatHint = source === "text" && selected ? t(`conversion.formats.${selected.type}`) : undefined;
  const targetOptions = targets.map((target) => (
    <option key={conversionTargetKey(target)} value={conversionTargetKey(target)} disabled={target.policy !== "strict"}>
      {t(conversionTypeLabel(target))}
      {target.policy === "unsupported" &&
        t("conversion.unsupported", { reason: target.reason ?? t("conversion.unavailableTarget") })}
    </option>
  ));

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function cancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    editor.close();
  }
  const changeTarget = (event: ChangeEvent<HTMLSelectElement>) => editor.selectTarget(event.target.value);
  const changeTimezone = (event: ChangeEvent<HTMLInputElement>) => editor.changeTimezone(event.target.value);
  const runPreview = () => void editor.runPreview();
  const apply = () => void editor.apply();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      aria-modal="true"
      data-slot="docblocks/database-conversion-dialog"
      className="
        fixed inset-0 m-auto max-h-[90dvh] w-lg max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border border-border
        bg-popover p-4 text-popover-foreground shadow-lg
        backdrop:bg-black/40
      "
      onCancel={cancel}
      onKeyDown={stopPropagation}
    >
      <div className="grid gap-3 text-sm">
        <header>
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("conversion.title", { name: props.column.name })}
          </h2>
          <p id={`${id}-description`} className="text-muted-foreground">
            {t("conversion.description")}
          </p>
        </header>
        {loading && <p role="status">{t("conversion.loading")}</p>}
        {unavailable && <p role="status">{t("conversion.noTargets")}</p>}
        {options.kind === "failed" && (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-destructive">
              {options.message || t("conversion.optionsFailed")}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={editor.reloadOptions}>
              {t("state.retry")}
            </Button>
          </div>
        )}
        {targets.length > 0 && (
          <label className="grid gap-1">
            {t("conversion.target")}
            <BareSelect
              value={selection}
              disabled={!hasTargets || applying}
              onChange={changeTarget}
              aria-describedby={formatHint ? `${id}-format` : undefined}
            >
              <option value="">{t("conversion.selectTarget")}</option>
              {targetOptions}
            </BareSelect>
          </label>
        )}
        {formatHint && (
          <p id={`${id}-format`} className="text-muted-foreground">
            {formatHint}
          </p>
        )}
        {needsTimezone && (
          <label className="grid gap-1">
            {t("conversion.timezone")}
            <Input
              required
              aria-describedby={`${id}-timezone`}
              value={editor.timezone}
              onChange={changeTimezone}
              disabled={applying}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
        )}
        {needsTimezone && (
          <p id={`${id}-timezone`} className="text-muted-foreground">
            {t("conversion.timezoneHint")}
          </p>
        )}
        {check.kind === "pending" && <p role="status">{t("conversion.checking")}</p>}
        {check.kind === "failed" && (
          <p role="alert" className="text-destructive">
            {check.message || t("conversion.previewFailed")}
          </p>
        )}
        {(check.kind === "applyFailed" || check.kind === "conflict") && (
          <p role="alert" className="text-destructive">
            {t(`conversion.${check.kind}`)} {check.message}
          </p>
        )}
        {preview && <ConversionPreviewPanel preview={preview} onIssue={props.onIssue} />}
        {applying && <p role="status">{t("conversion.applying")}</p>}
        {applying && props.checkStatus && (
          <Button data-slot="docblocks/database-conversion-status" onClick={props.checkStatus}>
            {t("history.pending")}
          </Button>
        )}
        <footer className="flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={editor.close} disabled={applying}>
            {t("conversion.cancel")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={runPreview} disabled={!editor.canPreview}>
            {t("conversion.preview")}
          </Button>
          <Button type="button" size="sm" onClick={apply} disabled={!editor.canApply}>
            {t("conversion.apply")}
          </Button>
        </footer>
      </div>
    </dialog>
  );
}

function ConversionDialog(props: ConversionDialogProps) {
  const { tableId, column, conversions } = props;
  const key = JSON.stringify([
    extensionId(conversions),
    tableId,
    column.id,
    conversionSource(column),
    column.refTableId,
  ]);
  return <ConversionDialogSession key={key} {...props} />;
}

export { ConversionDialog };
