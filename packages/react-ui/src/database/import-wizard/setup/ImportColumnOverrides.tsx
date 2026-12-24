import { useTranslation } from "react-i18next";

import type { ChangeEvent } from "react";

import { BareSelect, Checkbox, Input, Label } from "../../../shared/ui";
import type { ImportColumn, ImportColumnOverride, ImportColumnType } from "../../bridge";

const COLUMN_TYPES: readonly ImportColumnType[] = [
  "text",
  "integer",
  "numeric",
  "boolean",
  "date",
  "timestamptz",
  "json",
  "enum",
];

interface ImportColumnOverridesProps {
  columns: ImportColumn[];
  overrides: ImportColumnOverride[];
  onChange: (overrides: ImportColumnOverride[]) => void;
}

interface ColumnOverrideInputProps {
  sourceKey: string;
  column?: ImportColumn;
  override?: ImportColumnOverride;
  onChange: (override: ImportColumnOverride) => void;
}

function ColumnOverrideInput({ sourceKey, column, override, onChange }: ColumnOverrideInputProps) {
  const { t } = useTranslation("databaseImportSetup");

  function changeName(event: ChangeEvent<HTMLInputElement>) {
    const next = { sourceKey, ...override };
    if (event.currentTarget.value) next.name = event.currentTarget.value;
    else delete next.name;
    onChange(next);
  }

  function changeType(event: ChangeEvent<HTMLSelectElement>) {
    const type = COLUMN_TYPES.find((type) => type === event.currentTarget.value);
    const next = { sourceKey, ...override };
    if (type !== undefined) next.type = type;
    else delete next.type;
    onChange(next);
  }

  function changeSkip(checked: boolean | "indeterminate") {
    onChange({ sourceKey, ...override, skip: checked === true });
  }

  return (
    <div
      className="
        grid min-w-0 grid-cols-1 items-center gap-2 rounded-md border border-border bg-muted/30 p-2
        sm:grid-cols-2
        lg:grid-cols-4
      "
    >
      <span className="text-sm font-medium wrap-anywhere">{sourceKey}</span>
      <Input
        size="sm"
        aria-label={t("columnName", { column: sourceKey })}
        placeholder={column?.name}
        value={override?.name ?? ""}
        onChange={changeName}
      />
      <BareSelect
        aria-label={t("columnType", { column: sourceKey })}
        value={override?.type ?? ""}
        onChange={changeType}
      >
        <option value="">
          {column && !override?.type ? t("inferredType", { type: t(`type.${column.type}`) }) : t("inferType")}
        </option>
        {COLUMN_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`type.${type}`)}
          </option>
        ))}
      </BareSelect>
      <Label>
        <Checkbox checked={override?.skip ?? column?.skip ?? false} onCheckedChange={changeSkip} />
        {t("columnSkip", { column: sourceKey })}
      </Label>
    </div>
  );
}

function ImportColumnOverrides({ columns, overrides, onChange }: ImportColumnOverridesProps) {
  const { t } = useTranslation("databaseImportSetup");
  const columnsByKey = new Map(columns.map((column) => [column.sourceKey, column]));
  const overridesByKey = new Map(overrides.map((override) => [override.sourceKey, override]));
  const sourceKeys = new Set([...columnsByKey.keys(), ...overridesByKey.keys()]);
  if (!sourceKeys.size) return null;

  function changeOverride(next: ImportColumnOverride) {
    const byKey = new Map(overridesByKey);
    if (next.name !== undefined || next.type !== undefined || next.skip !== undefined) byKey.set(next.sourceKey, next);
    else byKey.delete(next.sourceKey);
    onChange([...byKey.values()]);
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t("columns")}</legend>
      {[...sourceKeys].map((sourceKey) => (
        <ColumnOverrideInput
          key={sourceKey}
          sourceKey={sourceKey}
          column={columnsByKey.get(sourceKey)}
          override={overridesByKey.get(sourceKey)}
          onChange={changeOverride}
        />
      ))}
    </fieldset>
  );
}

export { ImportColumnOverrides };
