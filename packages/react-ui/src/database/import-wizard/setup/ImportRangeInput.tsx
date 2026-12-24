import { useTranslation } from "react-i18next";

import type { ChangeEvent } from "react";

import { BareSelect, Input, Label } from "../../../shared/ui";
import type { ImportGridRange, ImportHeader, ImportPreviewRange } from "../../bridge";

interface ImportRangeInputProps {
  range: ImportGridRange;
  checkedRange?: ImportPreviewRange;
  onChange: (range: ImportGridRange) => void;
}

type Bound = "firstColumn" | "lastColumn" | "lastDataRow";

function BoundaryInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: number;
  onChange: (value?: number) => void;
}) {
  function change(event: ChangeEvent<HTMLInputElement>) {
    const { value, valueAsNumber, validity } = event.currentTarget;
    onChange(value === "" && !validity.badInput ? undefined : valueAsNumber);
  }
  return (
    <Label className="flex-col items-start">
      {label}
      <Input
        type="number"
        size="sm"
        min={1}
        step={1}
        value={Number.isNaN(value) ? "" : (value ?? "")}
        onChange={change}
      />
    </Label>
  );
}

function ImportRangeInput({ range, checkedRange, onChange }: ImportRangeInputProps) {
  const { t } = useTranslation("databaseImportSetup");
  const { header } = range;

  function setHeader(header: ImportHeader) {
    onChange({ ...range, header });
  }

  function changeHeader(event: ChangeEvent<HTMLSelectElement>) {
    const mode = event.currentTarget.value;
    const checkedHeader = checkedRange?.kind === "grid" ? checkedRange.header : null;
    if (mode === "header") {
      setHeader(checkedHeader?.kind === "header" ? checkedHeader : { kind: "header", firstRow: 1, lastRow: 1 });
    } else if (mode === "noHeader") {
      setHeader(checkedHeader?.kind === "noHeader" ? checkedHeader : { kind: "noHeader", firstDataRow: 1 });
    } else {
      setHeader({ kind: "auto" });
    }
  }

  function setHeaderBound(bound: "firstRow" | "lastRow") {
    return (value?: number) => {
      if (header.kind === "header") setHeader({ ...header, [bound]: value ?? NaN });
    };
  }

  function setFirstDataRow(value?: number) {
    setHeader({ kind: "noHeader", firstDataRow: value ?? NaN });
  }

  function setGridBound(bound: Bound) {
    return (value?: number) => {
      const next = { ...range };
      if (value === undefined) delete next[bound];
      else next[bound] = value;
      onChange(next);
    };
  }

  return (
    <>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
        <Label className="flex-col items-start">
          {t("header")}
          <BareSelect className="w-full" value={header.kind} onChange={changeHeader}>
            <option value="auto">{t("autoHeader")}</option>
            <option value="header">{t("headerRows")}</option>
            <option value="noHeader">{t("noHeader")}</option>
          </BareSelect>
        </Label>
        {header.kind === "header" && (
          <>
            <BoundaryInput label={t("firstHeaderRow")} value={header.firstRow} onChange={setHeaderBound("firstRow")} />
            <BoundaryInput label={t("lastHeaderRow")} value={header.lastRow} onChange={setHeaderBound("lastRow")} />
          </>
        )}
        {header.kind === "noHeader" && (
          <BoundaryInput label={t("firstDataRow")} value={header.firstDataRow} onChange={setFirstDataRow} />
        )}
        <BoundaryInput label={t("lastDataRow")} value={range.lastDataRow} onChange={setGridBound("lastDataRow")} />
        <BoundaryInput label={t("firstColumn")} value={range.firstColumn} onChange={setGridBound("firstColumn")} />
        <BoundaryInput label={t("lastColumn")} value={range.lastColumn} onChange={setGridBound("lastColumn")} />
      </div>
      <p className="text-xs text-muted-foreground">{t("rangeHint")}</p>
    </>
  );
}

export { ImportRangeInput };
