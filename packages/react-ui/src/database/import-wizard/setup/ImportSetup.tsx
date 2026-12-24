import { useTranslation } from "react-i18next";

import type { ChangeEvent } from "react";

import { Alert, AlertDescription, Button, Input, Label } from "../../../shared/ui";
import type { ImportColumnOverride, ImportJobsExtension } from "../../bridge";
import { ImportColumnOverrides } from "./ImportColumnOverrides";
import { ImportFilePicker } from "./ImportFilePicker";
import { ImportPreviewView } from "./ImportPreviewView";
import { ImportSettingsInput } from "./ImportSettingsInput";
import { useImportSetup } from "./use-import-setup";

interface ImportSetupProps {
  imports: ImportJobsExtension;
  onStart: (previewId: string, name: string) => void;
  isCurrent: () => boolean;
  onAccessDenied: () => void;
}

function ImportSetup({ imports, onStart, isCurrent, onAccessDenied }: ImportSetupProps) {
  const { t } = useTranslation("databaseImportSetup");
  const { draft, invalid, name, file, setName, status, preview, stageFile, editSettings, refreshPreview, start } =
    useImportSetup(imports, onStart, isCurrent, onAccessDenied);
  const started = status.kind === "started";
  const failure = status.kind === "stageFailed" || status.kind === "previewFailed" ? status : null;
  const pending = status.kind === "staging" || status.kind === "checking";
  const hint = pending || status.kind === "dirty" ? t(status.kind) : null;

  function chooseFile(file: File) {
    void stageFile(file);
  }

  function changeName(event: ChangeEvent<HTMLInputElement>) {
    setName(event.currentTarget.value);
  }

  function changeOverrides(overrides: ImportColumnOverride[]) {
    if (!draft) return;
    const next = { ...draft.settings };
    if (overrides.length) next.overrides = overrides;
    else delete next.overrides;
    editSettings(next);
  }

  function checkPreview() {
    void refreshPreview();
  }

  return (
    <div data-slot="docblocks/database-import-setup" className="flex min-w-0 flex-col gap-3">
      <ImportFilePicker file={file} disabled={started} onFile={chooseFile} />
      {hint && (
        <p role="status" className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {failure && (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{t(failure.kind)}</p>
            {failure.detail && <p>{failure.detail}</p>}
          </AlertDescription>
        </Alert>
      )}
      {draft && (
        <fieldset disabled={started} className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3">
          <ImportSettingsInput
            settings={draft.settings}
            sheets={draft.source.sheets}
            checkedRange={draft.lastPreview?.range}
            onChange={editSettings}
          />
          <ImportColumnOverrides
            columns={draft.lastPreview?.columns ?? []}
            overrides={draft.settings.overrides ?? []}
            onChange={changeOverrides}
          />
          {invalid && <p className="text-sm text-destructive">{t(invalid)}</p>}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            disabled={!!invalid || pending}
            onClick={checkPreview}
          >
            {t("preview")}
          </Button>
        </fieldset>
      )}
      {preview && <ImportPreviewView preview={preview} />}
      <div className="flex min-w-0 flex-col items-start gap-3 border-t border-border pt-3 sm:flex-row sm:items-end">
        <Label className="w-full min-w-0 flex-col items-start sm:max-w-sm">
          {t("name")}
          <Input value={name} onChange={changeName} disabled={!draft || started} />
        </Label>
        <Button type="button" disabled={!preview || !name.trim()} onClick={start}>
          {t("create")}
        </Button>
      </div>
    </div>
  );
}

export { ImportSetup };
