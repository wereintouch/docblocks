import { useTranslation } from "react-i18next";

import { useRef } from "react";
import type { ChangeEvent } from "react";

import { Button, Input } from "../../../shared/ui";

interface ImportFilePickerProps {
  file: Pick<File, "name" | "size"> | null;
  disabled: boolean;
  onFile: (file: File) => void;
}

function ImportFilePicker({ file, disabled, onFile }: ImportFilePickerProps) {
  const { t, i18n } = useTranslation("databaseImportSetup");
  const inputRef = useRef<HTMLInputElement>(null);
  const size = file ? t("fileSize", { size: new Intl.NumberFormat(i18n.language).format(file.size) }) : null;

  function openPicker() {
    inputRef.current?.click();
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (selected) onFile(selected);
  }

  return (
    <div className="grid min-w-0 gap-2 rounded-md border border-border bg-muted/30 p-3">
      <Input
        ref={inputRef}
        className="hidden"
        type="file"
        accept=".csv,.xlsx,.json"
        aria-label={t("file")}
        onChange={chooseFile}
        disabled={disabled}
      />
      <Button type="button" variant="outline" className="justify-self-start" onClick={openPicker} disabled={disabled}>
        {file ? t("replaceFile") : t("file")}
      </Button>
      {file ? (
        <p role="status" className="min-w-0 text-xs text-muted-foreground">
          <span className="wrap-anywhere">{file.name}</span> <span>{size}</span>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">{t("fileHint")}</p>
      )}
    </div>
  );
}

export { ImportFilePicker };
