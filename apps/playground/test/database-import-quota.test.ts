import { expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";
import { EXACT } from "./database-exact-helpers";

it("bounds active uploads per owner including duplicate requests and releases slots", async () => {
  const memory = createMemoryDatabaseBridge();
  const imports = (await withFormulaProjection(memory, true).openProjection!(EXACT)).extensions!.imports!;
  const other = (
    await withFormulaProjection(memory, true, { ownerId: "other", canImport: true }).openProjection!(EXACT)
  ).extensions!.imports!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const file = new File(["a\n1\n"], "data.csv");
  const read = file.arrayBuffer.bind(file);
  vi.spyOn(file, "arrayBuffer").mockImplementation(async () => {
    await gate;
    return read();
  });
  const pending = ["same", "same", "third", "fourth"].map((id) => imports.stageImport(file, id));
  try {
    const overflow = (id: string) =>
      Promise.race([
        imports.stageImport(file, id).then(
          () => "accepted",
          (error: unknown) => error
        ),
        new Promise<string>((resolve) => setTimeout(() => resolve("pending"), 20)),
      ]);
    expect(await overflow("same")).toMatchObject({ code: "limit_exceeded" });
    expect(await overflow("fifth")).toMatchObject({ code: "limit_exceeded" });
    await expect(other.stageImport(new File(["x"], "other.csv"), "other")).resolves.toBeDefined();
  } finally {
    release();
  }
  const results = await Promise.all(pending);
  expect(results[0]!.sourceId).toBe(results[1]!.sourceId);
  expect((await imports.stageImport(file, "same")).sourceId).toBe(results[0]!.sourceId);
  await expect(imports.stageImport(new File(["changed"], "data.csv"), "same")).rejects.toMatchObject({
    code: "idempotency_conflict",
  });
  await expect(imports.stageImport(new File(["x"], "bad.txt"), "bad")).rejects.toMatchObject({ code: "validation" });
  await expect(imports.stageImport(new File(["x"], "new.csv"), "new")).resolves.toBeDefined();
});

it("releases upload slots after read failures and grant revocation", async () => {
  let granted = true;
  const memory = createMemoryDatabaseBridge({ importAllowed: () => granted });
  const imports = (await withFormulaProjection(memory, true).openProjection!(EXACT)).extensions!.imports!;
  const broken = new File(["a"], "broken.csv");
  vi.spyOn(broken, "arrayBuffer").mockRejectedValue(new Error("read failed"));
  for (let i = 0; i < 4; i++) {
    await expect(imports.stageImport(broken, `broken-${i}`)).rejects.toMatchObject({ code: "validation" });
  }
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const file = new File(["a"], "data.csv");
  const read = file.arrayBuffer.bind(file);
  vi.spyOn(file, "arrayBuffer").mockImplementation(async () => {
    await gate;
    return read();
  });
  const pending = imports.stageImport(file, "revoked");
  granted = false;
  release();
  await expect(pending).rejects.toMatchObject({ code: "forbidden" });
  granted = true;
  await expect(imports.stageImport(file, "revoked")).resolves.toBeDefined();
});

it("fails closed at capacity while preserving retries and a queued job's cancellation", async () => {
  vi.useFakeTimers();
  try {
    const memory = createMemoryDatabaseBridge();
    const imports = (await withFormulaProjection(memory, true).openProjection!(EXACT)).extensions!.imports!;
    const source = await imports.stageImport(new File(["a\n1\n"], "data.csv"), "upload");
    const { previewId } = await imports.previewImport(source.sourceId, source.defaults);
    const input = { previewId, jobId: "queued", name: "Queued" };
    const start = ctx("start");
    const queued = await imports.startImport(input, start);
    const other = { ...input, jobId: "other" };
    await imports.startImport(other, ctx("other-start"));
    // Distinct start operation IDs consume history without changing the job.
    for (let i = 0; i < 4092; i++) await imports.startImport(input, ctx(`retry-${i}`));
    await expect(imports.startImport(input, ctx("overflow"))).rejects.toMatchObject({ code: "limit_exceeded" });
    await expect(imports.startImport({ ...input, jobId: "overflow" }, ctx("new-job"))).rejects.toMatchObject({
      code: "limit_exceeded",
    });
    const foreign = (
      await withFormulaProjection(memory, true, { ownerId: "foreign", canImport: true }).openProjection!(EXACT)
    ).extensions!.imports!;
    await expect(foreign.getImport(input.jobId)).rejects.toMatchObject({ code: "not_found" });
    const foreignSource = await foreign.stageImport(new File(["a\n1\n"], "data.csv"), "upload");
    const foreignPreview = await foreign.previewImport(foreignSource.sourceId, foreignSource.defaults);
    expect(
      (await foreign.startImport({ ...input, previewId: foreignPreview.previewId }, ctx("foreign-start"))).state
    ).toBe("queued");
    expect(await imports.startImport(input, start)).toEqual(queued);
    expect(await imports.getImport(input.jobId)).toEqual(queued);
    expect(await imports.listImports()).toHaveLength(2);
    const cancel = ctx("cancel");
    expect((await imports.cancelImport(input.jobId, cancel)).state).toBe("cancelled");
    expect((await imports.cancelImport(input.jobId, cancel)).state).toBe("cancelled");
    expect((await imports.cancelImport(other.jobId, ctx("other-cancel"))).state).toBe("cancelled");
    await expect(imports.startImport({ ...input, name: "Changed" }, start)).rejects.toMatchObject({
      code: "idempotency_conflict",
    });
    await expect(imports.cancelImport(input.jobId, ctx("extra"))).rejects.toMatchObject({ code: "limit_exceeded" });
    await expect(imports.getImport("missing")).rejects.toMatchObject({ code: "not_found" });
  } finally {
    vi.useRealTimers();
  }
});
