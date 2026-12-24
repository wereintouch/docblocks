import { useTranslation } from "react-i18next";

import { type ChangeEvent, useId } from "react";

import { Button } from "../../shared/ui/Button";
import { Input } from "../../shared/ui/Input";
import { FormulaPreviewPanel } from "./FormulaPreviewPanel";
import { FormulaReference } from "./FormulaReference";
import { FormulaSuggestions } from "./FormulaSuggestions";
import { type FormulaEditorProps, useFormulaEditor } from "./use-formula-editor";

function FormulaEditor(props: FormulaEditorProps) {
  const { t } = useTranslation("database");
  const id = useId();
  const editor = useFormulaEditor(props);
  const { target, preview, registry, saving, stale } = editor;
  const title = target ? t("formula.title") : t("formula.newTitle");
  const changeName = (event: ChangeEvent<HTMLInputElement>) => editor.setName(event.target.value);
  const save = () => void editor.save();
  const error = editor.registryError ?? editor.saveError ?? preview.error;
  const loading = !registry && !editor.registryError;

  return (
    <div data-slot="docblocks/database-formula-editor" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="min-w-0 text-base font-medium wrap-anywhere">
          {title}
          {target && ` · ${target.name}`}
        </h2>
        <Button variant="ghost" size="icon" onClick={props.onClose} aria-label={t("formula.cancel")}>
          ×
        </Button>
      </div>
      {!target && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("formula.nameLabel")}
          <Input
            data-slot="docblocks/database-formula-name"
            value={editor.name}
            disabled={saving || stale}
            onChange={changeName}
            placeholder={t("formula.namePlaceholder")}
          />
        </label>
      )}
      <div className="flex flex-col gap-1">
        <label className="text-xs text-muted-foreground" htmlFor={id}>
          {t("formula.expressionLabel")}
        </label>
        <FormulaSuggestions
          inputId={id}
          text={editor.text}
          setText={editor.setText}
          fields={editor.fields}
          registry={registry}
          disabled={!!(saving || stale || editor.incompatible)}
        />
        {preview.parseError && (
          <span data-slot="docblocks/database-formula-parse-error" className="text-xs text-destructive">
            {t(`formula.diagnostics.${preview.parseError}`)}
          </span>
        )}
      </div>
      {loading && <span role="status">{t("formula.registryLoading")}</span>}
      {registry && <FormulaReference registry={registry} fields={editor.fields} />}
      <FormulaPreviewPanel pending={preview.pending} result={preview.result} />
      {editor.changesType && (
        <span role="alert" data-slot="docblocks/database-formula-type-warning" className="text-xs">
          {t("formula.typeWarning")}
        </span>
      )}
      {editor.incompatible && <span role="alert">{t("formula.diagnostics.unsupported_registry_version")}</span>}
      {!props.run && <span role="status">{t("history.unavailable")}</span>}
      {stale && <span role="alert">{t("formula.schemaChanged")}</span>}
      {error && (
        <span role="alert" data-slot="docblocks/database-formula-error" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <div className="sticky -bottom-5 flex justify-end gap-2 border-t border-border bg-popover py-3">
        <Button variant="outline" size="sm" onClick={props.onClose}>
          {t("formula.cancel")}
        </Button>
        <Button size="sm" disabled={!editor.canSave} onClick={save}>
          {t("formula.save")}
        </Button>
      </div>
    </div>
  );
}

export { FormulaEditor };
