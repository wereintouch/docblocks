import { useTranslation } from "react-i18next";

import { useId } from "react";

import { Alert, AlertDescription, Badge, Button } from "../../../shared/ui";
import type { ImportIssue, ImportJobsExtension, ImportLocation } from "../../bridge";
import { useImportIssues } from "./use-import-issues";

interface ImportJobIssuesProps {
  imports: ImportJobsExtension;
  jobId: string;
  onAccessDenied?: () => void;
}

function ImportIssueLocation({ location }: { location: ImportLocation }) {
  const { t } = useTranslation("databaseImportReport");
  if (location.kind === "json") {
    const key = location.key === undefined ? "location.jsonIndex" : "location.jsonKey";
    return t(key, { index: location.index, key: location.key });
  }
  const { sheet, row, field } = location;
  if (sheet === null) {
    return field === undefined ? t("location.row", { row }) : t("location.rowField", { row, field });
  }
  return field === undefined
    ? t("location.sheetRow", { sheet, row })
    : t("location.sheetRowField", { sheet, row, field });
}

function ImportIssueItem({ issue }: { issue: ImportIssue }) {
  const { t } = useTranslation("databaseImportReport");
  const variant = issue.disposition === "skipRow" ? "secondary" : "outline";
  return (
    <li className="grid gap-1 py-2">
      <Badge variant={variant}>{t(`issues.${issue.disposition}`)}</Badge>
      <span className="wrap-anywhere">
        <ImportIssueLocation location={issue.location} />
      </span>
      <span className="wrap-anywhere text-muted-foreground">{t("issues.reason", { reason: issue.reason })}</span>
    </li>
  );
}

function ImportJobIssues({ imports, jobId, onAccessDenied }: ImportJobIssuesProps) {
  const { t } = useTranslation("databaseImportReport");
  const headingId = useId();
  const { page, cursors, loading, error, loadFirst, loadPrevious, loadNext } = useImportIssues(
    imports,
    jobId,
    onAccessDenied
  );
  const unavailable = error === "denied";
  const status = loading ? t("issues.loading") : t("issues.page", { page: cursors.length });

  return (
    <section aria-labelledby={headingId} data-slot="docblocks/database-import-issues" className="grid gap-2">
      <h4 id={headingId} className="text-sm font-medium">
        {t("issues.title")}
      </h4>
      {error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{t(`issues.error.${error}`)}</AlertDescription>
        </Alert>
      )}
      {page === null && !unavailable && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={loading}
          onClick={loadFirst}
        >
          {t("issues.view")}
        </Button>
      )}
      {(loading || page !== null) && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}
      {page !== null && (
        <>
          {page.items.length === 0 && <p className="text-sm">{t("issues.empty")}</p>}
          {page.items.length > 0 && (
            <ul key={cursors.length} aria-busy={loading} className="divide-y divide-border text-sm">
              {page.items.map((issue, index) => (
                <ImportIssueItem key={index} issue={issue} />
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || cursors.length < 2}
              onClick={loadPrevious}
            >
              {t("issues.previous")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || page.nextCursor === null}
              onClick={loadNext}
            >
              {t("issues.next")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

export { ImportJobIssues };
