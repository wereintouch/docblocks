import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, Button } from "../../shared/ui";
import type { DatabaseImportWizardProps, ImportJobsExtension } from "../bridge";
import { useImportJobs } from "./jobs/use-import-jobs";
import { ImportJobReport } from "./report";
import { ImportSetup } from "./setup";

function ImportSession({
  imports,
  retryHorizonSeconds,
  onSelect,
}: {
  imports: ImportJobsExtension;
  retryHorizonSeconds: number;
  onSelect: DatabaseImportWizardProps["onSelect"];
}) {
  const { t } = useTranslation("databaseImportReport");
  const jobs = useImportJobs(imports, retryHorizonSeconds);
  const { activeId, job, busy, recent } = jobs;
  const error = activeId ? jobs.error : jobs.listError;
  if (jobs.accessDenied) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t("accessDenied")}</AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="grid min-w-0 gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{t("requestFailed", { code: error.code })}</AlertDescription>
        </Alert>
      )}
      {activeId ? (
        <>
          {busy && <p role="status">{t("waiting")}</p>}
          {job && (
            <ImportJobReport imports={imports} job={job} onSelect={onSelect} onAccessDenied={jobs.denyJobAccess} />
          )}
          <div className="flex flex-wrap gap-2">
            {jobs.canCheck && error && (
              <Button type="button" size="sm" disabled={busy} onClick={jobs.check}>
                {t("check")}
              </Button>
            )}
            {(job?.state === "queued" || job?.state === "running") && (
              <Button type="button" size="sm" disabled={busy} onClick={jobs.cancel}>
                {t("cancel")}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={jobs.leave}>
              {t("back")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <ImportSetup
            imports={imports}
            onStart={jobs.start}
            isCurrent={jobs.isSetupCurrent}
            onAccessDenied={jobs.denySetupAccess}
          />
          {recent.length > 0 && (
            <section aria-label={t("recent")} className="grid min-w-0 gap-2 border-t border-border pt-3">
              <h3 className="text-sm font-medium">{t("recent")}</h3>
              {recent.map((entry) => (
                <Button
                  key={entry.jobId}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto min-h-8 justify-start text-start wrap-anywhere whitespace-normal"
                  onClick={() => jobs.open(entry.jobId)}
                >
                  {t("recentJob", {
                    name: entry.state === "succeeded" ? entry.tableRef.name : entry.jobId,
                    status: t(`state.${entry.state}`),
                  })}
                </Button>
              ))}
            </section>
          )}
          {error && (
            <Button type="button" size="sm" variant="outline" onClick={jobs.refresh}>
              {t("refresh")}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export { ImportSession };
