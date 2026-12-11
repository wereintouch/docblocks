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

function useImportJobs(imports: ImportJobsExtension): UseImportJobs {
  const [snapshot, setSnapshot] = useState<{ imports: ImportJobsExtension; value: UseImportJobs } | null>(null);

  useLayoutEffect(() => {
    const session = createImportJobRequests(imports, (value) => setSnapshot({ imports, value }));
    session.mount();
    return session.dispose;
  }, [imports]);

  return snapshot?.imports === imports ? snapshot.value : INACTIVE_IMPORT_JOBS;
}

export { useImportJobs };
