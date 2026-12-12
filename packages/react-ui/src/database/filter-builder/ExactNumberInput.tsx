import { useTranslation } from "react-i18next";

import { useState } from "react";
import type { ChangeEvent, ClipboardEvent } from "react";

import { Input } from "../../shared/ui";
import type { BridgeColumn } from "../bridge";
import { isExactFilterOperand } from "./utils";
import type { ExactFilterOperandKind } from "./utils";

interface ExactNumberInputProps {
  kind: NonNullable<BridgeColumn["exactNumber"]>;
  label: string;
  operator: string;
  valueKind: ExactFilterOperandKind;
  value: unknown;
  onChange: (value: string | string[] | undefined) => void;
}

function exactNumberDraftOf(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) ? value.map((entry) => (typeof entry === "string" ? entry : "")).join(", ") : "";
}

function ExactNumberInput({ kind, label, operator, valueKind, value, onChange }: ExactNumberInputProps) {
  const { t } = useTranslation("database");
  const [edit, setEdit] = useState<{ text: string; operand: string | string[] | undefined } | null>(null);
  if (edit !== null && edit.operand !== value) setEdit(null);
  const text = edit?.text ?? exactNumberDraftOf(value);
  const multiValue = valueKind === "list";
  const invalid = (text !== "" || value != null) && !isExactFilterOperand(value, kind, operator, valueKind);

  const updateDraft = (text: string) => {
    const candidate = multiValue ? text.split(",").map((part) => part.trim()) : text;
    // Incomplete edits stay visible but clear the previous applicable operand.
    const operand = isExactFilterOperand(candidate, kind, operator, valueKind) ? candidate : undefined;
    setEdit({ text, operand });
    onChange(operand);
  };
  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => updateDraft(event.target.value);
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    // A single-line input strips line breaks. Preserve token boundaries so
    // pasting two lines of digits cannot turn them into one valid operand.
    const singleLine = pasted.replace(/\r\n?|\n/g, " ");
    if (singleLine === pasted) return;
    event.preventDefault();
    const start = event.currentTarget.selectionStart ?? text.length;
    const end = event.currentTarget.selectionEnd ?? start;
    updateDraft(text.slice(0, start) + singleLine + text.slice(end));
  };

  return (
    <Input
      type="text"
      inputMode={multiValue ? undefined : "decimal"}
      size="sm"
      data-slot="docblocks/filter-value"
      className="min-w-0 flex-1 border-input aria-invalid:border-destructive"
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={multiValue ? t("filter.valuePlaceholder") : undefined}
      value={text}
      onChange={onInputChange}
      onPaste={onPaste}
    />
  );
}

export { ExactNumberInput };
