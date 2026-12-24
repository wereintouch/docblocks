import { useLayoutEffect, useState } from "react";

import type { ImportJobsExtension } from "../../bridge";
import type { UseImportJobs } from "./job-models";
import { EMPTY_IMPORT_JOBS, createImportJobRequests } from "./job-requests";

const noop = () => {};
const INACTIVE_IMPORT_JOBS: UseImportJobs = {
  ...EMPTY_IMPORT_JOBS,
  start: noop,
  open: noop,
  check: noop,
  cancel: noop,
  leave: noop,
  refresh: noop,
  isSetupCurrent: () => false,
  denySetupAccess: noop,
};

function useImportJobs(imports: ImportJobsExtension, retryHorizonSeconds = Infinity): UseImportJobs {
  const [snapshot, setSnapshot] = useState<{
    imports: ImportJobsExtension;
    retryHorizonSeconds: number;
    value: UseImportJobs;
  } | null>(null);

  useLayoutEffect(() => {
    const session = createImportJobRequests(imports, retryHorizonSeconds, (value) =>
      setSnapshot({ imports, retryHorizonSeconds, value })
    );
    session.mount();
    return session.dispose;
  }, [imports, retryHorizonSeconds]);

  return snapshot?.imports === imports && snapshot.retryHorizonSeconds === retryHorizonSeconds
    ? snapshot.value
    : INACTIVE_IMPORT_JOBS;
}

export { useImportJobs };
