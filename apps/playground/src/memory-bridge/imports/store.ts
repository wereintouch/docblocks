import { BridgeError } from "docblocks-react-ui";
import type { ImportJob, ImportJobsExtension } from "docblocks-react-ui";

import type { MemoryBridgeCore } from "../core";
import type { MemoryBridgeOptions } from "../models";
import { clone } from "../utils";
import type { ImportSession } from "./models";
import { buildImportPlan } from "./preview";
import { runImport } from "./publish";
import { type JobEntry, conflict, ownerStore } from "./retention";
import { fail } from "./selection-helpers";
import { selectSource, stageSource } from "./source";

const PAGE_SIZE = 100;

function missing(): never {
  throw new BridgeError("not_found", "Import not found.");
}
function invalid(error: unknown): never {
  if (error instanceof BridgeError) throw error;
  return fail("invalid_file");
}

/** Private identifiers and operation fingerprints never enter shared table history. */
function createImportStore(core: MemoryBridgeCore, options: MemoryBridgeOptions) {
  const owners = new Map<string, ReturnType<typeof ownerStore>>();
  return (session: ImportSession): ImportJobsExtension => {
    const store = owners.get(session.ownerId) ?? ownerStore();
    owners.set(session.ownerId, store);
    const { sources, uploads, previews, jobs, requests } = store;
    const { ownerId } = session;
    function allowed() {
      return session.canImport === true && (!options.importAllowed || options.importAllowed(ownerId) === true);
    }
    function authorize() {
      if (!allowed())
        throw new BridgeError("forbidden", "Permission denied.", { details: { reason: "permission_denied" } });
    }
    function lookup(id: string) {
      store.recent.get(id);
      const entry = jobs.get(id) ?? missing();
      authorize();
      return entry;
    }
    return {
      async stageImport(file, requestId) {
        authorize();
        if (!requestId) fail("invalid_request");
        store.acquireUpload();
        let pending: Promise<Awaited<ReturnType<typeof stageSource>>> | undefined;
        try {
          const existing = uploads.get(requestId);
          const saved = sources.get(requests.get(requestId) ?? "");
          pending = existing ? existing.then((source) => stageSource(file, source)) : stageSource(file, saved);
          if (!existing) uploads.set(requestId, pending);
          const source = await pending;
          authorize();
          if (!sources.get(source.staged.sourceId)) sources.set(source.staged.sourceId, source);
          requests.set(requestId, source.staged.sourceId);
          return clone(source.staged);
        } catch (error) {
          return invalid(error);
        } finally {
          if (pending && uploads.get(requestId) === pending) uploads.delete(requestId);
          store.releaseUpload();
        }
      },
      async previewImport(sourceId, settings) {
        const source = sources.get(sourceId) ?? missing();
        authorize();
        try {
          const plan = buildImportPlan(
            selectSource(source, settings),
            settings,
            crypto.randomUUID(),
            options.importSampleLimit ?? 50
          );
          const result = clone(plan.preview);
          previews.set(result.previewId, plan);
          return result;
        } catch (error) {
          return invalid(error);
        }
      },
      async startImport({ jobId, name, previewId }, ctx) {
        const plan = previews.get(previewId);
        const fingerprint = core.fingerprintOf("startImport", { jobId, name, previewId });
        store.recent.get(jobId);
        const existing = jobs.get(jobId);
        if (
          !plan &&
          !store.expiredPreviews.has(previewId) &&
          !store.retired.has(jobId) &&
          existing?.fingerprint !== fingerprint
        )
          missing();
        authorize();
        if (store.retired.has(jobId)) throw new BridgeError("idempotency_expired", "Import history has expired.");
        if (existing) {
          if (existing.fingerprint !== fingerprint) conflict();
          store.remember(ctx, fingerprint);
          return clone(existing.job);
        }
        if (!plan)
          throw new BridgeError("conflict", "Refresh the expired import preview.", {
            details: { reason: "preview_expired" },
          });
        if (!jobId || typeof name !== "string" || !name.trim() || !plan.preview.columns.some((field) => !field.skip))
          fail("invalid_import");
        store.remember(ctx, fingerprint, jobId);
        const job: ImportJob = {
          jobId,
          state: "queued",
          total: plan.preview.totals.dataRows,
          processed: 0,
          totals: { createdRows: 0, skippedRows: 0, skippedCells: 0 },
        };
        const entry: JobEntry = { job, fingerprint, issues: plan.issues, cursors: new Map() };
        jobs.set(jobId, entry);
        setTimeout(
          () =>
            void runImport(core, options, entry, name, plan, allowed).finally(() => {
              store.release(jobId);
              store.recent.set(jobId, true);
            }),
          0
        );
        return clone(job);
      },
      async getImport(jobId) {
        return clone(lookup(jobId).job);
      },
      async listImports() {
        authorize();
        for (const id of jobs.keys()) store.recent.get(id);
        return Array.from(jobs.values(), (entry) => clone(entry.job)).reverse();
      },
      async cancelImport(jobId, ctx) {
        const entry = lookup(jobId);
        store.remember(ctx, core.fingerprintOf("cancelImport", { jobId }), undefined, jobId);
        if (entry.job.state === "queued" || entry.job.state === "running")
          entry.job = { ...entry.job, state: "cancelled" };
        return clone(entry.job);
      },
      async readImportIssues(jobId, cursor) {
        const { issues, cursors } = lookup(jobId);
        const index = cursor === undefined ? 0 : (cursors.get(cursor) ?? missing());
        const items = clone(issues.slice(index, index + PAGE_SIZE));
        const next = index + items.length;
        const nextCursor = next < issues.length ? core.fingerprintOf("importIssues", { ownerId, jobId, next }) : null;
        if (nextCursor) cursors.set(nextCursor, next);
        return { items, nextCursor };
      },
    };
  };
}

export { createImportStore };
