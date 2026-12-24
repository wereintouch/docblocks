import { useTranslation } from "react-i18next";

import type { ChangeEvent } from "react";

import { BareSelect, Input, Label } from "../../../shared/ui";
import type { ImportGridRange, ImportPreviewRange, ImportSettings, ImportSheet } from "../../bridge";
import { ImportRangeInput } from "./ImportRangeInput";

interface ImportSettingsInputProps {
  settings: ImportSettings;
  sheets: ImportSheet[];
  checkedRange?: ImportPreviewRange;
  onChange: (settings: ImportSettings) => void;
}

function ImportSettingsInput({ settings, sheets, checkedRange, onChange }: ImportSettingsInputProps) {
  const { t } = useTranslation("databaseImportSetup");

  function changeSheet(event: ChangeEvent<HTMLSelectElement>) {
    if (settings.format !== "xlsx") return;
    const next = { ...settings, sheet: event.currentTarget.value };
    delete next.overrides;
    onChange(next);
  }

  function changeEncoding(event: ChangeEvent<HTMLSelectElement>) {
    if (settings.format !== "csv") return;
    const encoding = event.currentTarget.value === "windows-1251" ? "windows-1251" : "utf-8";
    onChange({ ...settings, encoding });
  }

  function changeDelimiter(event: ChangeEvent<HTMLInputElement>) {
    if (settings.format !== "csv") return;
    const next = { ...settings };
    const { value } = event.currentTarget;
    if (value) next.delimiter = value === "\\t" ? "\t" : value;
    else delete next.delimiter;
    onChange(next);
  }

  function changeDateSetting(key: "timezone" | "dateFormat") {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const next = { ...settings };
      if (event.currentTarget.value) next[key] = event.currentTarget.value;
      else delete next[key];
      onChange(next);
    };
  }

  function changeRange(range: ImportGridRange) {
    if (settings.format !== "json") onChange({ ...settings, range });
  }

  const delimiter = settings.format === "csv" && settings.delimiter === "\t" ? "\\t" : undefined;
  return (
    <>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {settings.format === "xlsx" && (
          <Label className="flex-col items-start">
            {t("sheet")}
            <BareSelect className="w-full" value={settings.sheet} onChange={changeSheet}>
              {sheets.map((sheet) => (
                <option key={sheet.id} value={sheet.id}>
                  {sheet.name}
                </option>
              ))}
            </BareSelect>
          </Label>
        )}
        {settings.format === "csv" && (
          <>
            <Label className="flex-col items-start">
              {t("delimiter")}
              <Input
                size="sm"
                value={delimiter ?? settings.delimiter ?? ""}
                placeholder={t("autoDelimiter")}
                onChange={changeDelimiter}
              />
            </Label>
            <Label className="flex-col items-start">
              {t("encoding")}
              <BareSelect className="w-full" value={settings.encoding} onChange={changeEncoding}>
                <option value="utf-8">{t("utf8")}</option>
                <option value="windows-1251">{t("windows1251")}</option>
              </BareSelect>
            </Label>
          </>
        )}
        <Label className="flex-col items-start">
          {t("timezone")}
          <Input size="sm" value={settings.timezone ?? ""} onChange={changeDateSetting("timezone")} />
        </Label>
        <Label className="flex-col items-start">
          {t("dateFormat")}
          <Input size="sm" value={settings.dateFormat ?? ""} onChange={changeDateSetting("dateFormat")} />
        </Label>
      </div>
      {settings.format !== "json" && (
        <ImportRangeInput range={settings.range} checkedRange={checkedRange} onChange={changeRange} />
      )}
    </>
  );
}

export { ImportSettingsInput };
