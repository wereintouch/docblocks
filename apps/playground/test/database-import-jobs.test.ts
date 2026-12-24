import type { ImportJob, ImportJobsExtension, ProtocolDescriptor } from "docblocks-react-ui";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection, withViewerProjection } from "../src/memory-bridge";
import type { MemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx, recordingObserver } from "./database-bridge-helpers";

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
function session(memory: MemoryDatabaseBridge, ownerId = "owner", canImport = true) {
  return withFormulaProjection(memory, true, { ownerId, canImport }).openProjection!(offer);
}
const csv = 'code,active,label\n00123,true,"North, depot"\n00000,false,West\n';
async function prepare(imports: ImportJobsExtension, text = csv) {
  const source = await imports.stageImport(new File([text], "data.csv"), "upload");
  const preview = await imports.previewImport(source.sourceId, source.defaults);
  return { source, input: { jobId: "job-1", previewId: preview.previewId, name: "Imported items" } };
}

it.each([1, 2])("recovers a lost reply and cancels on the appropriate side of publication at %i/2", async (stop) => {
  let release!: () => void;
  let reached!: (job: ImportJob) => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const checkpoint = new Promise<ImportJob>((resolve) => (reached = resolve));
  const onCommit = vi.fn();
  const memory = createMemoryDatabaseBridge({
    onCommit,
    importCheckpoint: async (job) => {
      if (job.processed === stop) {
        reached(job);
        await blocked;
      }
    },
  });
  const imports = (await session(memory)).extensions!.imports!;
  const { input } = await prepare(imports);
  const start = ctx();
  // Discard the accepted response at the transport boundary. The caller
  // knows only its original job ID and must not submit another import.
  const send = async () => {
    await imports.startImport(input, start);
    throw new Error("Lost start response");
  };
  await expect(send()).rejects.toThrow("Lost start response");
  expect(await checkpoint).toMatchObject({ state: "running", processed: stop, total: 2 });
  const reopened = await session(memory);
  const recovery = reopened.extensions!.imports!;
  const job = await recovery.getImport(input.jobId);
  expect(job).toEqual(await checkpoint);
  expect(job).not.toHaveProperty("tableRef");
  expect(await recovery.listImports()).toEqual([job]);
  expect(await recovery.startImport(input, start)).toEqual(job);
  await expect(recovery.startImport({ ...input, name: "Other" }, ctx())).rejects.toMatchObject({
    code: "idempotency_conflict",
  });
  expect(await reopened.listTables()).toEqual([]);
  expect(onCommit).not.toHaveBeenCalled();
  const cancel = ctx();
  if (stop === 1) expect(await imports.cancelImport(input.jobId, cancel)).toEqual({ ...job, state: "cancelled" });
  release();
  await vi.waitFor(async () =>
    expect((await recovery.getImport(input.jobId)).state).toBe(stop === 1 ? "cancelled" : "succeeded")
  );
  const terminal = await recovery.getImport(input.jobId);
  expect(await recovery.cancelImport(input.jobId, cancel)).toEqual(terminal);
  expect(await recovery.startImport(input, start)).toEqual(terminal);
  expect(onCommit).toHaveBeenCalledTimes(stop - 1);
  if (stop === 1) {
    expect(terminal).toEqual({ ...job, state: "cancelled" });
    expect(await reopened.listTables()).toEqual([]);
    expect(memory.captureSnapshot().tables).toEqual([]);
    return;
  }
  if (terminal.state !== "succeeded") throw new Error("Missing import");
  expect(await reopened.listTables()).toEqual([terminal.tableRef]);
  const snapshot = await reopened.snapshotTable(terminal.tableRef.id, {});
  expect(snapshot.page.rows.map((row) => snapshot.columns.map((col) => row.cells[col.id]))).toEqual([
    ["00123", true, "North, depot"],
    ["00000", false, "West"],
  ]);
  await expect(reopened.getOperationStatus(start.operationId)).rejects.toMatchObject({ code: "operation_unknown" });
});

it("hides other owners' resources and checks grants independently of document rights", async () => {
  const memory = createMemoryDatabaseBridge();
  const imports = (await session(memory)).extensions!.imports!;
  const { source, input } = await prepare(imports);
  await imports.startImport(input, ctx());
  const foreign = (await session(memory, "other")).extensions!.imports!;
  for (const real of [true, false]) {
    const id = real ? input.jobId : "missing";
    for (const request of [
      () => foreign.previewImport(real ? source.sourceId : id, source.defaults),
      () => foreign.startImport({ ...input, previewId: real ? input.previewId : id }, ctx()),
      () => foreign.getImport(id),
      () => foreign.cancelImport(id, ctx()),
      () => foreign.readImportIssues(id),
    ]) {
      const error = await request().catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "not_found", message: "Import not found." });
      expect(error).not.toHaveProperty("details.reason");
    }
  }
  expect(await foreign.listImports()).toEqual([]);
  const denied = (await session(memory, "owner", false)).extensions!.imports!;
  await expect(denied.startImport(input, ctx())).rejects.toMatchObject({
    code: "forbidden",
    details: { reason: "permission_denied" },
  });
  await expect(denied.stageImport(new File([csv], "x.csv"), "x")).rejects.toMatchObject({ code: "forbidden" });
});

it("matches the full descriptor and both independent ready capability sets with working import methods", async () => {
  const fixture = JSON.parse(readFileSync("../../packages/react-ui/conformance/dbx-v1/X08.json", "utf8")) as {
    cases: { given: { extensionCapabilities: string[]; extensionSections: string[] } }[];
  };
  const { extensionCapabilities, extensionSections } = fixture.cases[1]!.given;
  const memory = createMemoryDatabaseBridge();
  const a = await session(memory),
    b = await session(memory, "other");
  const { result } = await a.createTable({ name: "Shared" }, ctx());
  const protocol = await a.describeProtocol();
  expect(protocol.capabilities).toEqual(expect.arrayContaining(extensionCapabilities));
  for (const bridge of [a, b]) {
    expect(await bridge.describeProtocol()).toEqual(protocol);
    expect(Object.keys(bridge.extensions!).sort()).toEqual([...extensionSections].sort());
    expect(Object.keys(bridge.extensions!.imports!).sort()).toEqual([
      "cancelImport",
      "getImport",
      "listImports",
      "previewImport",
      "readImportIssues",
      "stageImport",
      "startImport",
    ]);
    expect(await bridge.extensions!.imports!.listImports()).toEqual([]);
    const ready: ProtocolDescriptor[] = [];
    const observer = recordingObserver();
    const sub = bridge.subscribeTable(
      result.id,
      { afterSeq: 0 },
      { ...observer, ready: (info) => ready.push(info.protocol) }
    );
    expect(ready).toEqual([protocol]);
    expect(observer.envelopes[0]).toMatchObject({ prevSeq: null, seq: 1 });
    sub.unsubscribe();
  }
  for (const handle of [memory, await withViewerProjection(memory).openProjection!(offer)]) {
    expect((await handle.describeProtocol()).capabilities).not.toContain("importJobsV1");
    expect(handle.extensions?.imports).toBeUndefined();
  }
});
