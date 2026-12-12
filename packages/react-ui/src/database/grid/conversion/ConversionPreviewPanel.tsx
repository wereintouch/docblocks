import { useTranslation } from "react-i18next";

import { Button } from "../../../shared/ui";
import { ArrowRight } from "../../../shared/ui/icons";
import type { ConversionDependency, ConversionIssue, ConversionPreview, ConversionSample } from "../../bridge";

interface ConversionPreviewPanelProps {
  preview: ConversionPreview;
  onIssue: (rowId: string) => void;
}

function ConversionSampleRow({ sample, onIssue }: { sample: ConversionSample; onIssue: (rowId: string) => void }) {
  const { t } = useTranslation("database");
  const empty = t("conversion.emptyValue");
  const before = conversionSampleValue(sample.before, empty);
  const after = conversionSampleValue(sample.after, empty);
  const label = t("conversion.sampleRow", { rowId: sample.rowId, before, after });
  const navigate = () => onIssue(sample.rowId);
  return (
    <li>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={navigate}
        aria-label={label}
        className="h-auto w-full justify-start font-mono break-all whitespace-pre-wrap"
      >
        <span>{before}</span>
        <ArrowRight aria-hidden="true" />
        <span>{after}</span>
      </Button>
    </li>
  );
}

function conversionSampleValue(value: unknown, empty: string): string {
  if (typeof value === "string") return value === "" ? '""' : value;
  return value == null ? empty : (JSON.stringify(value) ?? empty);
}

function ConversionIssueRow({ issue, onIssue }: { issue: ConversionIssue; onIssue: (rowId: string) => void }) {
  const { t } = useTranslation("database");
  const reason = t(`conversion.reasons.${issue.reason}`, { defaultValue: issue.reason });
  const navigate = () => onIssue(issue.rowId);
  return (
    <li>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={navigate}
        className="h-auto w-full justify-start break-all whitespace-normal"
      >
        {t("conversion.issueRow", { rowId: issue.rowId, reason })}
      </Button>
    </li>
  );
}

function ConversionImpacts({ dependencies }: { dependencies: readonly ConversionDependency[] }) {
  const { t } = useTranslation("database");
  const labels = new Set(
    dependencies.map((dependency) => {
      if (dependency.kind === "formula") {
        const key = dependency.blocking ? "conversion.impacts.formulaBlocking" : "conversion.impacts.formula";
        return t(key, { columnId: dependency.columnId });
      }
      return t(`conversion.impacts.${dependency.kind}.${dependency.scope}`);
    })
  );
  const impacts = Array.from(labels, (label) => <li key={label}>{label}</li>);
  return (
    <div>
      <h3 className="font-medium">{t("conversion.impactTitle")}</h3>
      {impacts.length > 0 ? <ul className="list-disc ps-4">{impacts}</ul> : <p>{t("conversion.noImpacts")}</p>}
    </div>
  );
}

function ConversionPreviewPanel({ preview, onIssue }: ConversionPreviewPanelProps) {
  const { t } = useTranslation("database");
  const samples = preview.samples.map((sample) => (
    <ConversionSampleRow key={sample.rowId} sample={sample} onIssue={onIssue} />
  ));
  const issues = preview.issues.map((issue) => (
    <ConversionIssueRow key={JSON.stringify([issue.rowId, issue.reason])} issue={issue} onIssue={onIssue} />
  ));
  const truncated = preview.invalidCount > new Set(preview.issues.map(({ rowId }) => rowId)).size;
  return (
    <section
      data-slot="docblocks/database-conversion-preview"
      className="grid gap-2 rounded-md border border-border p-3"
    >
      <h3 className="font-medium">{t("conversion.previewTitle")}</h3>
      <p role="status">{t("conversion.invalidCount", { count: preview.invalidCount })}</p>
      <ConversionImpacts dependencies={preview.dependencies} />
      <div>
        <h3 className="font-medium">{t("conversion.samples")}</h3>
        {samples.length > 0 ? <ul>{samples}</ul> : <p>{t("conversion.noSamples")}</p>}
      </div>
      {issues.length > 0 && <ul aria-label={t("conversion.issues")}>{issues}</ul>}
      {truncated && <p>{t("conversion.truncatedIssues")}</p>}
    </section>
  );
}

export { ConversionPreviewPanel };
