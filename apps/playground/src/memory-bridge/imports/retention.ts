import { BridgeError } from "docblocks-react-ui";
import type { ImportIssue, ImportJob, MutationContext } from "docblocks-react-ui";

import type { ImportPlan } from "./models";
import { fail } from "./selection-helpers";
import type { Source } from "./source";

const MINUTE = 60_000;
const HISTORY_CAPACITY = 4096;
const UPLOAD_CAPACITY = 4;

interface JobEntry {
  job: ImportJob;
  fingerprint: string;
  issues: ImportIssue[];
  cursors: Map<string, number>;
}

function conflict(): never {
  throw new BridgeError("idempotency_conflict", "The import request has changed.");
}

/** A timer releases idle payloads; a synchronous check handles suspended tabs. */
function cache<T>(capacity: number, minutes: number, onRemove?: (key: string) => void) {
  const entries = new Map<string, { value: T; expires: number; timer: ReturnType<typeof setTimeout> }>();
  function remove(key: string) {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    clearTimeout(entry.timer);
    onRemove?.(key);
  }
  return {
    get(key: string) {
      const entry = entries.get(key);
      if (!entry) return;
      if (entry.expires > Date.now()) return entry.value;
      remove(key);
    },
    set(key: string, value: T) {
      for (const [id, entry] of entries) if (entry.expires <= Date.now()) remove(id);
      if (entries.has(key)) remove(key);
      if (entries.size >= capacity) remove(entries.keys().next().value!);
      const timer = setTimeout(() => remove(key), minutes * MINUTE);
      timer.unref?.();
      entries.set(key, { value, timer, expires: Date.now() + minutes * MINUTE });
    },
  };
}

function ownerStore() {
  // Compact tombstones prevent duplicate publication after the payload is gone.
  let activeUploads = 0;
  const operations = new Map<string, string>();
  const reservations = new Set<string>();
  const requests = new Map<string, string>();
  const expiredPreviews = new Set<string>();
  const jobs = new Map<string, JobEntry>();
  const retired = new Set<string>();
  const recent = cache<true>(12, 60, (id) => {
    jobs.delete(id);
    retired.add(id);
  });
  const previews = cache<ImportPlan>(4, 10, (id) => {
    expiredPreviews.add(id);
    if (expiredPreviews.size > 128) expiredPreviews.delete(expiredPreviews.values().next().value!);
  });
  return {
    sources: cache<Source>(4, 30, (id) => {
      for (const [request, source] of requests) if (source === id) requests.delete(request);
    }),
    requests,
    uploads: new Map<string, Promise<Source>>(),
    previews,
    expiredPreviews,
    jobs,
    retired,
    recent,
    acquireUpload() {
      if (activeUploads >= UPLOAD_CAPACITY) fail("max_active_uploads", true);
      activeUploads++;
    },
    releaseUpload() {
      activeUploads--;
    },
    release(jobId: string) {
      reservations.delete(jobId);
    },
    remember(ctx: MutationContext, fingerprint: string, reserve?: string, cancel?: string) {
      if (!ctx.operationId) fail("invalid_operation");
      const existing = operations.get(ctx.operationId);
      if (existing !== undefined && existing !== fingerprint) conflict();
      const consuming = cancel !== undefined && reservations.has(cancel);
      const needed = (existing === undefined ? 1 : 0) + (reserve === undefined ? 0 : 1) - (consuming ? 1 : 0);
      if (operations.size + reservations.size + needed > HISTORY_CAPACITY) fail("import_history", true);
      if (reserve !== undefined && jobs.size + retired.size >= HISTORY_CAPACITY) fail("import_history", true);
      operations.set(ctx.operationId, fingerprint);
      if (reserve !== undefined) reservations.add(reserve);
      if (consuming) reservations.delete(cancel!);
    },
  };
}

export { conflict, ownerStore };
export type { JobEntry };
