import { useTranslation } from "react-i18next";

import { useId, useState } from "react";

import { Alert, AlertDescription } from "../../../shared/ui";
import type { ImportJob, ImportJobsExtension, ImportTotals, TableRef } from "../../bridge";
import { ImportJobIssues } from "./ImportJobIssues";
import { SelectImportedTable } from "./SelectImportedTable";

interface ImportJobReportProps {
  imports: ImportJobsExtension;
  job: ImportJob;
  onSelect: (table: TableRef) => void | Promise<void>;
  onAccessDenied?: () => void;
}

function ImportJobTotals({ createdRows, skippedRows, skippedCells }: ImportTotals) {
  const { t } = useTranslation("databaseImportReport");
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <div>
        <dt>{t("totals.createdRows")}</dt>
        <dd className="font-medium tabular-nums">{createdRows}</dd>
      </div>
      <div>
        <dt>{t("totals.skippedRows")}</dt>
        <dd className="font-medium tabular-nums">{skippedRows}</dd>
      </div>
      <div>
        <dt>{t("totals.skippedCells")}</dt>
        <dd className="font-medium tabular-nums">{skippedCells}</dd>
      </div>
    </dl>
  );
}

function CurrentImportJobReport({ imports, job, onSelect, onAccessDenied }: ImportJobReportProps) {
  const { t } = useTranslation("databaseImportReport");
  const headingId = useId();
  const active = job.state === "queued" || job.state === "running";
  const progress = t("processed", { processed: job.processed, total: job.total });
  const progressValue = job.total > 0 ? job.processed : undefined;
  const progressMax = job.total > 0 ? job.total : undefined;
  const status = t(`state.${job.state}`);
  const failureMessage = job.state === "failed" ? job.error?.message || t("failedMessage") : null;
  const canShowIssues = !active || job.totals.skippedRows > 0 || job.totals.skippedCells > 0;

  return (
    <section aria-labelledby={headingId} data-slot="docblocks/database-import-report" className="grid gap-3">
      <h3 id={headingId} className="font-medium">
        {t("title")}
      </h3>
      <p role="status" className="flex flex-wrap justify-between gap-2 text-sm">
        <span>{status}</span>
        <span>{progress}</span>
      </p>
      {active && (
        <progress aria-label={t("progressLabel")} value={progressValue} max={progressMax} className="w-full" />
      )}
      {failureMessage !== null && (
        <Alert variant="destructive">
          <AlertDescription>{failureMessage}</AlertDescription>
        </Alert>
      )}
      <ImportJobTotals {...job.totals} />
      {canShowIssues && <ImportJobIssues imports={imports} jobId={job.jobId} onAccessDenied={onAccessDenied} />}
      {job.state === "succeeded" && <SelectImportedTable table={job.tableRef} onSelect={onSelect} />}
    </section>
  );
}

function ImportJobReport(props: ImportJobReportProps) {
  const { imports, job } = props;
  const [scope, setScope] = useState({ imports, version: 0 });
  // An authenticated session that reuses its adapter must remount the report on identity changes.
  if (scope.imports !== imports) {
    setScope({ imports, version: scope.version + 1 });
    return null;
  }
  return <CurrentImportJobReport key={`${scope.version}:${job.jobId}`} {...props} />;
}

export { ImportJobReport };
