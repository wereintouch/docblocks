import { toBridgeError } from "../../bridge";
import type { BridgeError, ImportJob, ImportJobsExtension } from "../../bridge";
import { newMutationContext } from "../../use-database-table";
import { isImportAccessDenied } from "../is-import-access-denied";
import type { ImportJobActions, ImportJobSelection, ImportJobsState, UseImportJobs } from "./job-models";

const POLL_DELAY_MS = 1000;
const EMPTY_IMPORT_JOBS: ImportJobsState = {
  recent: [],
  activeId: null,
  canCheck: false,
  job: null,
  busy: false,
  error: null,
  listError: null,
  accessDenied: false,
};

function isPendingImport(job: ImportJob): boolean {
  return job.state === "queued" || job.state === "running";
}

function isAmbiguousImportOutcome(error: BridgeError): boolean {
  return (
    error.code === "transient" ||
    error.code === "timeout" ||
    error.code === "unavailable" ||
    error.code === "operation_unknown" ||
    error.code === "idempotency_expired"
  );
}

function createImportJobRequests(
  imports: ImportJobsExtension,
  retryHorizonSeconds: number,
  publish: (view: UseImportJobs) => void
) {
  let state = EMPTY_IMPORT_JOBS;
  let active: ImportJobSelection | null = null;
  let listRequest: { updated: Map<string, ImportJob> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  function update(patch: Partial<ImportJobsState>) {
    state = { ...state, canCheck: active?.checkable ?? false, ...patch };
    publish({ ...state, ...actions, denyJobAccess: active?.denyAccess });
  }

  function stopTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function denyAccess() {
    if (disposed || state.accessDenied) return;
    stopTimer();
    active = null;
    listRequest?.updated.clear();
    listRequest = null;
    update({ ...EMPTY_IMPORT_JOBS, accessDenied: true });
  }

  function isSetupCurrent() {
    return !disposed && !state.accessDenied && active === null;
  }

  function denySetupAccess() {
    if (isSetupCurrent()) denyAccess();
  }

  async function loadRecent() {
    if (disposed || state.accessDenied) return;
    listRequest?.updated.clear();
    const request = { updated: new Map<string, ImportJob>() };
    listRequest = request;
    try {
      const listed = await imports.listImports();
      if (listRequest !== request) return;
      listRequest = null;
      const listedIds = new Set(listed.map((job) => job.jobId));
      // A list started before a job reply must not regress that job's state.
      const recent = [
        ...Array.from(request.updated.values()).filter((job) => !listedIds.has(job.jobId)),
        ...listed.map((job) => request.updated.get(job.jobId) ?? job),
      ];
      update({ recent, listError: null });
    } catch (reason) {
      if (listRequest !== request) return;
      listRequest = null;
      const listError = toBridgeError(reason);
      if (isImportAccessDenied(listError.code)) {
        denyAccess();
      } else {
        update({ recent: [], listError });
      }
    }
  }

  async function requestJob(
    selection: ImportJobSelection,
    busy: boolean,
    fetchJob: (isCurrent: () => boolean) => Promise<ImportJob>
  ) {
    stopTimer();
    const request = Symbol();
    selection.request = request;
    const isCurrent = () => active === selection && selection.request === request;
    update({ activeId: selection.id, busy, error: null });
    try {
      const job = await fetchJob(isCurrent);
      if (!isCurrent()) return;
      selection.request = null;
      selection.checkable = true;
      listRequest?.updated.set(job.jobId, job);
      const recent = state.recent.some((entry) => entry.jobId === job.jobId)
        ? state.recent.map((entry) => (entry.jobId === job.jobId ? job : entry))
        : [job, ...state.recent];
      update({ job, busy: false, recent });
      if (isPendingImport(job)) {
        timer = setTimeout(() => read(selection, false), POLL_DELAY_MS);
      }
    } catch (reason) {
      if (!isCurrent()) return;
      selection.request = null;
      const error = toBridgeError(reason);
      if (isImportAccessDenied(error.code)) {
        denyAccess();
      } else {
        update({ error, busy: false });
      }
    }
  }

  function read(selection: ImportJobSelection, busy: boolean) {
    if (active !== selection || selection.request !== null) return;
    // The request owns its error state and schedules only after settling.
    void requestJob(selection, busy, () => imports.getImport(selection.id));
  }

  function select(id: string, checkable: boolean): ImportJobSelection {
    const selection: ImportJobSelection = {
      id,
      checkable,
      request: null,
      denyAccess: () => {
        if (active === selection) denyAccess();
      },
    };
    active = selection;
    state = { ...state, job: null };
    return selection;
  }

  function start(previewId: string, name: string) {
    if (!isSetupCurrent()) return;
    const jobId = crypto.randomUUID();
    const context = newMutationContext();
    const selection = select(jobId, false);
    // A lost write reply is recovered through the allocated ID, never by resubmitting.
    void requestJob(selection, true, async (isCurrent) => {
      try {
        return await imports.startImport({ jobId, previewId, name }, context);
      } catch (reason) {
        const error = toBridgeError(reason);
        if (!isCurrent() || !isAmbiguousImportOutcome(error)) throw error;
        selection.checkable = true;
        return imports.getImport(jobId);
      }
    });
  }

  function open(jobId: string) {
    if (disposed || state.accessDenied) return;
    if (active?.id === jobId) {
      check();
    } else {
      read(select(jobId, true), true);
    }
  }

  function check() {
    if (active?.checkable) read(active, true);
  }

  function cancel() {
    const selection = active;
    if (!selection || state.busy || !state.job || !isPendingImport(state.job)) return;
    if (
      selection.cancelContext &&
      Date.now() - Date.parse(selection.cancelContext.issuedAt) > retryHorizonSeconds * 1000
    ) {
      selection.cancelContext = undefined;
      void requestJob(selection, true, () => imports.getImport(selection.id));
      return;
    }
    const context = (selection.cancelContext ??= newMutationContext());
    // Cancellation supersedes an in-flight poll; even a succeeded reply is authoritative.
    void requestJob(selection, true, async (isCurrent) => {
      try {
        const job = await imports.cancelImport(selection.id, context);
        if (isCurrent()) selection.cancelContext = undefined;
        return job;
      } catch (reason) {
        const error = toBridgeError(reason);
        if (!isCurrent()) throw error;
        if (error.code === "operation_unknown" || error.code === "idempotency_expired") {
          selection.cancelContext = undefined;
          return imports.getImport(selection.id);
        }
        if (!isAmbiguousImportOutcome(error)) selection.cancelContext = undefined;
        throw error;
      }
    });
  }

  function refresh() {
    // The list request owns its error state.
    void loadRecent();
  }

  function leave() {
    if (!active) return;
    active = null;
    stopTimer();
    update({ activeId: null, job: null, busy: false, error: null });
    refresh();
  }

  const actions: ImportJobActions = { start, open, check, cancel, leave, refresh, isSetupCurrent, denySetupAccess };
  return {
    mount() {
      update(EMPTY_IMPORT_JOBS);
      refresh();
    },
    dispose() {
      disposed = true;
      stopTimer();
      active = null;
      listRequest?.updated.clear();
      listRequest = null;
      state = EMPTY_IMPORT_JOBS;
    },
  };
}

export { createImportJobRequests, EMPTY_IMPORT_JOBS };
