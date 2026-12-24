import { useTranslation } from "react-i18next";

import type { FormulaPreview } from "../bridge";

const SAMPLE_LIMIT = 10;

function FormulaPreviewPanel({ pending, result }: { pending: boolean; result?: FormulaPreview }) {
  const { t } = useTranslation("database");
  const rows = result?.samples.slice(0, SAMPLE_LIMIT).map(({ rowId, value, error }) => {
    const label = error ? t(`formula.errors.${error.code}`, { defaultValue: error.code }) : String(value ?? "null");
    return (
      <span key={rowId} data-slot="docblocks/database-formula-preview-row" className="break-all">
        {label}
      </span>
    );
  });
  const diagnostics = result?.diagnostics
    .map(({ code, message }) => t(`formula.diagnostics.${code}`, { defaultValue: message ?? code }))
    .join("; ");
  const missingType = result?.resultType === null && !diagnostics;
  const empty = result?.resultType && !diagnostics && !rows?.length;
  return (
    <div
      className="flex min-w-0 flex-col gap-1 text-xs"
      data-slot="docblocks/database-formula-preview"
      aria-live="polite"
    >
      <span className="text-muted-foreground">{t("formula.previewLabel")}</span>
      <span className="text-muted-foreground">{t("formula.previewLimit", { count: SAMPLE_LIMIT })}</span>
      {pending && <span>{t("formula.checking")}</span>}
      {result?.resultType && (
        <span>
          {t("formula.resultLabel")}: {result.resultType}
        </span>
      )}
      {empty && <span>{t("formula.previewEmpty")}</span>}
      <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto font-mono">{rows}</div>
      {missingType && <span className="text-destructive">{t("formula.missingType")}</span>}
      {diagnostics && <span className="wrap-break-word text-destructive">{diagnostics}</span>}
    </div>
  );
}

export { FormulaPreviewPanel };
