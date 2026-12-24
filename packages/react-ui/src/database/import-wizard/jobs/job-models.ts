import type { BridgeError, ImportJob, MutationContext } from "../../bridge";

interface ImportJobsState {
  recent: ImportJob[];
  activeId: string | null;
  canCheck: boolean;
  job: ImportJob | null;
  busy: boolean;
  error: BridgeError | null;
  listError: BridgeError | null;
  accessDenied: boolean;
}

interface ImportJobActions {
  start: (previewId: string, name: string) => void;
  open: (jobId: string) => void;
  check: () => void;
  cancel: () => void;
  leave: () => void;
  refresh: () => void;
  isSetupCurrent: () => boolean;
  denySetupAccess: () => void;
}

type UseImportJobs = ImportJobsState & ImportJobActions & { denyJobAccess?: () => void };

interface ImportJobSelection {
  id: string;
  checkable: boolean;
  request: symbol | null;
  cancelContext?: MutationContext;
  denyAccess: () => void;
}

export type { ImportJobsState, ImportJobActions, UseImportJobs, ImportJobSelection };
