import { BridgeError } from "docblocks-react-ui";
import type { ImportIssue, ImportJob, MutationContext } from "docblocks-react-ui";

import type { ImportPlan } from "./models";
import { fail } from "./selection-helpers";
import type { Source } from "./source";

const MINUTE = 60_000;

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
      if (entries.size >= capacity) remove(entries.keys().next().value!);
      const timer = setTimeout(() => remove(key), minutes * MINUTE);
      timer.unref?.();
      entries.set(key, { value, timer, expires: Date.now() + minutes * MINUTE });
    },
  };
}

function ownerStore() {
  // Compact tombstones prevent duplicate publication after the payload is gone.
  const operations = new Map<string, string>();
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
    remember(ctx: MutationContext, fingerprint: string) {
      if (!ctx.operationId) fail("invalid_operation");
      const existing = operations.get(ctx.operationId);
      if (existing !== undefined && existing !== fingerprint) conflict();
      operations.set(ctx.operationId, fingerprint);
    },
  };
}

export { conflict, ownerStore };
export type { JobEntry };
