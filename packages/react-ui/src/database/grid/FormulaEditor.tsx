/**
 * The formula editor's panel (the `formulaV1` extension's UI stand): the
 * expression's text input (the package's parser stand — the field's names
 * over the table's ordinary fields), the registry's function reference,
 * the live preview (the result's type, the per-row samples over the
 * bridge's `previewFormula`, the diagnostics), and the `saveFormula`'s
 * commit (the new column's create / the existing formula's replace). The
 * save stands the schema's live revision's CAS; the bridge's envelope
 * (the field event) rebaselines the grid.
 */
import { useTranslation } from "react-i18next";

import { useEffect, useMemo, useState } from "react";

import type { Expr, FormulasExtension } from "../bridge";
import { FORMULA_REGISTRY_1 } from "../../formula";
import { parseFormulaText } from "../formula";
import type { FormulaParserField } from "../formula";

import { Button } from "../../shared/ui/Button";
import { newMutationContext } from "../use-database-table/utils";

interface FormulaEditorEditing {
  columnId: string;
  name: string;
  /** The expression's text stand (the AST's serialization over the field's names). */
  text: string;
}

interface FormulaEditorProps {
  tableId: string;
  formulas: FormulasExtension;
  /** The table's ordinary scalar fields (the field reference's candidates). */
  fields: FormulaParserField[];
  /** The table's formula columns (the replace's picks). */
  formulaColumns: Array<{ columnId: string; name: string; text: string }>;
  /** The schema's live revision (the save's CAS's pin). */
  schemaRevision: string | null;
  onClose: () => void;
}

const REGISTRY_VERSION = "registry-1";
const FORMULA_FUNCTION_IDS = FORMULA_REGISTRY_1.functions.map((descriptor) => descriptor.id);

/** The AST's text stand (the field's reference stands its name — the
 *  parser's field's mapping). */
function exprToText(expr: Expr, nameById: Map<string, string>): string {
  const scalarText = (value: string | boolean | number | null): string =>
    value === null ? "null" : typeof value === "string" ? `'${value}'` : String(value);
  const argText = (arg: Expr): string => {
    if (arg.kind === "field") return nameById.get(arg.columnId) ?? arg.columnId;
    if (arg.kind === "literal") return scalarText(arg.value);
    return `${arg.fn}(${arg.args.map(argText).join(", ")})`;
  };
  return argText(expr);
}

/** The function descriptor's reference line (the id, the argument's
 *  types, the result's inference). */
function functionLine(id: string, argTypes: string, resultTypes: string): string {
  return `${id}(${argTypes}) → ${resultTypes}`;
}

function FormulaEditor({ tableId, formulas, fields, formulaColumns, schemaRevision, onClose }: FormulaEditorProps) {
  const { t } = useTranslation("database");
  const [targetId, setTargetId] = useState<string>(formulaColumns.length > 0 ? formulaColumns[0]!.columnId : "__new__");
  const editingColumn = formulaColumns.find((entry) => entry.columnId === targetId);
  const [name, setName] = useState("");
  const [text, setText] = useState(editingColumn?.text ?? "");
  const [preview, setPreview] = useState<
    | { state: "idle" }
    | { state: "loading" }
    | { state: "done"; resultType: string | null; samples: Array<{ rowId: string; value: unknown; error?: { code: string } }>; diagnostics: string[] }
    | { state: "error"; message: string }
  >({ state: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The pick's change reseeds the name / the expression's drafts (the
  // column's own stands the initial stand — the pristine field's contract
  // over the header's rename).
  const onTargetChange = (value: string) => {
    setTargetId(value);
    const column = formulaColumns.find((entry) => entry.columnId === value);
    setText(column?.text ?? "");
    setError(null);
    setPreview({ state: "idle" });
  };

  const parse = useMemo(
    () =>
      text.trim() === ""
        ? null
        : parseFormulaText(text, {
            fields,
            registryFunctions: FORMULA_FUNCTION_IDS,
          }),
    [text, fields]
  );

  // The preview's debounce (the keystroke's stand — the bridge's call per
  // the settle).
  useEffect(() => {
    if (parse === null || !parse.ok) {
      setPreview({ state: "idle" });
      return;
    }
    const expr = parse.expr;
    const handle = window.setTimeout(() => {
      setPreview({ state: "loading" });
      formulas
        .previewFormula(tableId, { expr, registryVersion: REGISTRY_VERSION })
        .then((result) => {
          setPreview({
            state: "done",
            resultType: result.resultType ?? null,
            samples: result.samples.map((sample) => ({
              rowId: sample.rowId,
              value: sample.value,
              ...(sample.error !== undefined ? { error: sample.error } : {}),
            })),
            diagnostics: result.diagnostics.map((diagnostic) => diagnostic.code),
          });
        })
        .catch((cause) => setPreview({ state: "error", message: String(cause) }));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [parse, tableId, formulas]);

  const parseDiagnostics = parse !== null && parse.ok === false ? parse.diagnostics : [];
  const canSave =
    parse !== null &&
    parse.ok &&
    parseDiagnostics.length === 0 &&
    (preview.state !== "done" || preview.diagnostics.length === 0) &&
    (targetId === "__new__" ? name.trim() !== "" : true) &&
    schemaRevision !== null &&
    !saving;

  const onSave = async () => {
    if (!canSave || parse === null || !parse.ok) return;
    setSaving(true);
    setError(null);
    try {
      await formulas.saveFormula(
        tableId,
        {
          expr: parse.expr,
          registryVersion: REGISTRY_VERSION,
          name: name.trim(),
          expectedSchemaRevision: schemaRevision!,
          ...(targetId === "__new__" ? {} : { columnId: targetId }),
        },
        newMutationContext()
      );
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  const previewRows = preview.state === "done" ? preview.samples.slice(0, 10) : [];

  return (
    <div data-slot="docblocks/database-formula-editor" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{editingColumn ? t("formula.title") : t("formula.newTitle")}</span>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("formula.cancel")}>
          ×
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs text-muted-foreground" htmlFor="docblocks-formula-target">
          {t("formula.column")}
        </label>
        <select
          id="docblocks-formula-target"
          data-slot="docblocks/database-formula-target"
          value={targetId}
          onChange={(event) => onTargetChange(event.target.value)}
          className="
            w-full rounded-(--docblocks-radius) border-(length:--docblocks-border-width)
            border-(--docblocks-border-color) bg-card px-2 py-1 text-sm outline-none
          "
        >
          <option value="__new__">{t("formula.newColumn")}</option>
          {formulaColumns.map((column) => (
            <option key={column.columnId} value={column.columnId}>
              {column.name}
            </option>
          ))}
        </select>
      </div>

      {targetId === "__new__" && (
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground" htmlFor="docblocks-formula-name">
            {t("formula.nameLabel")}
          </label>
          <input
            id="docblocks-formula-name"
            data-slot="docblocks/database-formula-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("formula.namePlaceholder")}
            className="
              w-full rounded-(--docblocks-radius) border-(length:--docblocks-border-width)
              border-(--docblocks-border-color) bg-card px-2 py-1 text-sm outline-none
            "
          />
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label className="text-xs text-muted-foreground" htmlFor="docblocks-formula-expression">
          {t("formula.expressionLabel")}
        </label>
        <textarea
          id="docblocks-formula-expression"
          data-slot="docblocks/database-formula-expression"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("formula.expressionPlaceholder")}
          rows={4}
          spellCheck={false}
          className="
            w-full resize-y rounded-(--docblocks-radius) border-(length:--docblocks-border-width)
            border-(--docblocks-border-color) bg-card px-2 py-1 font-mono text-sm outline-none
          "
        />
        {parseDiagnostics.length > 0 && (
          <span data-slot="docblocks/database-formula-parse-error" className="text-xs text-red-600">
            {parseDiagnostics.map((diagnostic) => diagnostic.message).join("; ")}
          </span>
        )}
      </div>

      <details data-slot="docblocks/database-formula-functions" className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">{t("formula.functionsLabel")}</summary>
        <div className="mt-1 flex max-h-36 flex-col gap-0.5 overflow-y-auto pl-2 font-mono">
          {FORMULA_REGISTRY_1.functions.map((descriptor) => {
            const argTypes = descriptor.arguments
              .map((argument) => argument.types.join("|"))
              .join(", ");
            const resultType =
              descriptor.result.kind === "fixed" ? descriptor.result.type : descriptor.result.kind === "argument" ? "arg" : "common";
            return (
              <span key={descriptor.id}>{functionLine(descriptor.id, argTypes, resultType)}</span>
            );
          })}
        </div>
      </details>

      <div className="flex flex-col gap-1" data-slot="docblocks/database-formula-preview">
        <span className="text-xs text-muted-foreground">
          {t("formula.previewLabel")}
          {preview.state === "done" && preview.resultType !== null ? ` — ${t("formula.resultLabel")}: ${preview.resultType}` : ""}
        </span>
        {preview.state === "done" && previewRows.length === 0 && (
          <span className="text-xs text-muted-foreground">{t("formula.previewEmpty")}</span>
        )}
        {preview.state === "done" && previewRows.length > 0 && (
          <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto font-mono text-xs">
            {previewRows.map((sample) => (
              <span key={sample.rowId} data-slot="docblocks/database-formula-preview-row">
                {sample.error !== undefined ? t(`formula.errors.${sample.error.code}`, { defaultValue: sample.error.code }) : String(sample.value ?? "null")}
              </span>
            ))}
          </div>
        )}
        {preview.state === "done" && preview.diagnostics.length > 0 && (
          <span className="text-xs text-red-600">
            {preview.diagnostics.map((code) => t(`formula.diagnostics.${code}`, { defaultValue: code })).join("; ")}
          </span>
        )}
      </div>

      {error !== null && (
        <span data-slot="docblocks/database-formula-error" className="text-xs text-red-600">
          {error}
        </span>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onClose}>
          {t("formula.cancel")}
        </Button>
        <Button size="sm" disabled={!canSave} onClick={() => void onSave()}>
          {t("formula.save")}
        </Button>
      </div>
    </div>
  );
}

export { FormulaEditor, exprToText };
export type { FormulaEditorEditing };
