// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { ImportJob, ImportJobsExtension } from "../src/database/bridge";
import { useImportJobs } from "../src/database/import-wizard/jobs/use-import-jobs";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function running(jobId: string) {
  return {
    jobId,
    state: "running",
    processed: 0,
    total: 1,
    totals: { createdRows: 0, skippedRows: 0, skippedCells: 0 },
  } satisfies ImportJob;
}

function succeeded(jobId: string): ImportJob {
  return { ...running(jobId), state: "succeeded", tableRef: { id: "table", name: "Private import", revision: "1" } };
}

function extension() {
  return {
    stageImport: vi.fn<ImportJobsExtension["stageImport"]>(),
    previewImport: vi.fn<ImportJobsExtension["previewImport"]>(),
    startImport: vi.fn<ImportJobsExtension["startImport"]>(),
    getImport: vi.fn<ImportJobsExtension["getImport"]>(),
    listImports: vi.fn<ImportJobsExtension["listImports"]>().mockResolvedValue([]),
    cancelImport: vi.fn<ImportJobsExtension["cancelImport"]>(),
    readImportIssues: vi.fn<ImportJobsExtension["readImportIssues"]>(),
  } satisfies ImportJobsExtension;
}

async function run(action: () => void = () => {}) {
  await act(async () => action());
}

async function poll() {
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useImportJobs", () => {
  it("allocates one start before submission and recovers a lost reply using only its ID", async () => {
    const imports = extension();
    const reply = deferred<ImportJob>();
    imports.startImport.mockReturnValue(reply.promise);
    imports.getImport
      .mockRejectedValueOnce(new BridgeError("timeout", "Status temporarily unavailable"))
      .mockImplementation(async (id) => succeeded(id));
    const { result } = renderHook(() => useImportJobs(imports));

    act(() => {
      result.current.start("preview", "Name");
      result.current.start("preview", "Name");
    });
    expect(imports.startImport).toHaveBeenCalledTimes(1);
    const [input, ctx] = imports.startImport.mock.calls[0]!;
    expect(input).toEqual({ jobId: result.current.activeId, previewId: "preview", name: "Name" });
    expect(input.jobId).toBeTruthy();
    expect(ctx.operationId).toBeTruthy();
    expect(Date.parse(ctx.issuedAt)).not.toBeNaN();
    expect(result.current.busy).toBe(true);
    expect(imports.getImport).not.toHaveBeenCalled();

    await run(() => reply.reject(new Error("Connection dropped")));
    expect(imports.getImport).toHaveBeenCalledExactlyOnceWith(input.jobId);
    expect(result.current.error?.code).toBe("timeout");
    await run(result.current.check);
    expect(imports.getImport.mock.calls).toEqual([[input.jobId], [input.jobId]]);
    expect(imports.startImport).toHaveBeenCalledTimes(1);
    expect(result.current.job).toEqual(succeeded(input.jobId));
    expect(result.current.error).toBeNull();
  });

  it("keeps a deterministic start rejection until leaving for a fresh preview", async () => {
    const imports = extension();
    const expired = new BridgeError("validation", "Preview expired");
    imports.startImport.mockRejectedValue(expired);
    const { result } = renderHook(() => useImportJobs(imports));

    await run(() => result.current.start("expired", "Name"));
    expect(result.current.activeId).not.toBeNull();
    expect(result.current).toMatchObject({ job: null, error: expired, busy: false });
    await run(result.current.check);
    expect(imports.getImport).not.toHaveBeenCalled();
    await run(result.current.leave);
    expect(result.current).toMatchObject({ activeId: null, job: null, error: null });
  });

  it("lists recent jobs and reopens with a private read rather than trusting the list snapshot", async () => {
    const imports = extension();
    imports.listImports.mockResolvedValue([running("A")]);
    const first = deferred<ImportJob>();
    imports.getImport.mockReturnValueOnce(first.promise).mockResolvedValueOnce(succeeded("A"));
    const { result } = renderHook(() => useImportJobs(imports));
    await run();
    expect(result.current.recent).toEqual([running("A")]);

    act(() => result.current.open("A"));
    expect(result.current).toMatchObject({ activeId: "A", job: null, busy: true });
    act(result.current.leave);
    await run(() => result.current.open("A"));
    await run(() => first.resolve(running("A")));
    expect(imports.getImport.mock.calls).toEqual([["A"], ["A"]]);
    expect(result.current.job).toEqual(succeeded("A"));
  });

  it("reads the job instead of retrying an aged cancellation", async () => {
    vi.useFakeTimers();
    const imports = extension();
    imports.getImport.mockResolvedValue(running("A"));
    imports.cancelImport
      .mockRejectedValueOnce(new BridgeError("timeout", "lost"))
      .mockRejectedValueOnce(new BridgeError("timeout", "lost again"))
      .mockResolvedValueOnce(succeeded("A"));
    const { result } = renderHook(() => useImportJobs(imports, 30));
    await run(() => result.current.open("A"));
    await run(result.current.cancel);
    await run(result.current.cancel);
    expect(imports.cancelImport.mock.calls[1]![1]).toEqual(imports.cancelImport.mock.calls[0]![1]);
    vi.setSystemTime(Date.now() + 31_000);
    await run(result.current.cancel);
    expect(imports.cancelImport).toHaveBeenCalledTimes(2);
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    await run(result.current.cancel);
    expect(imports.cancelImport.mock.calls[2]![1].operationId).not.toBe(
      imports.cancelImport.mock.calls[0]![1].operationId
    );
    expect(result.current.job).toEqual(succeeded("A"));
  });

  it.each(["idempotency_expired", "operation_unknown"] as const)("retires a cancellation after %s", async (code) => {
    const imports = extension();
    imports.getImport.mockResolvedValue(running("A"));
    imports.cancelImport.mockRejectedValueOnce(new BridgeError(code, "lost")).mockResolvedValueOnce(succeeded("A"));
    const { result } = renderHook(() => useImportJobs(imports));
    await run(() => result.current.open("A"));
    await run(result.current.cancel);
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    expect(imports.cancelImport).toHaveBeenCalledOnce();
    await run(result.current.cancel);
    const ids = imports.cancelImport.mock.calls.map(([, ctx]) => ctx.operationId);
    expect(new Set(ids).size).toBe(2);
    expect(result.current.job).toEqual(succeeded("A"));
  });

  it("does not overlap polls and keeps the authoritative succeeded result of cancellation", async () => {
    vi.useFakeTimers();
    const imports = extension();
    const inFlight = deferred<ImportJob>();
    const staleList = deferred<ImportJob[]>();
    imports.getImport.mockResolvedValueOnce(running("A")).mockReturnValueOnce(inFlight.promise);
    imports.listImports.mockResolvedValueOnce([running("A")]).mockReturnValueOnce(staleList.promise);
    imports.cancelImport.mockResolvedValueOnce(succeeded("A"));
    const { result } = renderHook(() => useImportJobs(imports));
    await run(() => result.current.open("A"));
    act(result.current.refresh);
    await poll();
    await poll();
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    expect(result.current.busy).toBe(false);

    await run(result.current.cancel);
    expect(imports.cancelImport).toHaveBeenCalledExactlyOnceWith(
      "A",
      expect.objectContaining({ operationId: expect.any(String) })
    );
    expect(result.current.job).toEqual(succeeded("A"));
    await run(() => {
      inFlight.resolve(running("A"));
      staleList.resolve([running("A")]);
    });
    await poll();
    expect(result.current.job).toEqual(succeeded("A"));
    expect(result.current.recent).toEqual([succeeded("A")]);
    expect(imports.getImport).toHaveBeenCalledTimes(2);
  });

  it.each(["forbidden", "not_found"] as const)(
    "clears private job and list data on %s and ignores a stale list",
    async (code) => {
      vi.useFakeTimers();
      const imports = extension();
      const stale = deferred<ImportJob[]>();
      const denied = new BridgeError(code, "Import not accessible");
      imports.listImports.mockResolvedValueOnce([succeeded("B")]).mockReturnValueOnce(stale.promise);
      imports.getImport.mockResolvedValueOnce(running("A")).mockRejectedValueOnce(denied);
      const { result } = renderHook(() => useImportJobs(imports));
      await run(() => result.current.open("A"));
      expect(result.current.recent.length).toBeGreaterThan(0);
      act(result.current.refresh);
      await poll();
      expect(result.current).toMatchObject({ activeId: null, job: null, recent: [], accessDenied: true, busy: false });

      await run(() => {
        stale.resolve([succeeded("A"), succeeded("B")]);
        result.current.refresh();
        result.current.start("preview", "Name");
        result.current.open("B");
      });
      await poll();
      expect(result.current).toMatchObject({ activeId: null, job: null, recent: [] });
      expect(imports.getImport).toHaveBeenCalledTimes(2);
      expect(imports.listImports).toHaveBeenCalledTimes(2);
      expect(imports.startImport).not.toHaveBeenCalled();
    }
  );

  it("allows explicit status and list retries after failed refreshes", async () => {
    vi.useFakeTimers();
    const imports = extension();
    const offline = new BridgeError("unavailable", "Offline");
    imports.listImports.mockRejectedValueOnce(offline).mockResolvedValueOnce([running("A")]);
    imports.getImport
      .mockResolvedValueOnce(running("A"))
      .mockRejectedValueOnce(offline)
      .mockResolvedValueOnce(succeeded("A"));
    const { result } = renderHook(() => useImportJobs(imports));
    await run();
    expect(result.current.listError?.code).toBe("unavailable");
    await run(result.current.refresh);
    expect(result.current).toMatchObject({ recent: [running("A")], listError: null });

    await run(() => result.current.open("A"));
    await poll();
    expect(result.current).toMatchObject({ error: offline, busy: false });
    await run(result.current.check);
    expect(result.current).toMatchObject({ job: succeeded("A"), error: null, busy: false });
  });

  it("ignores an older selection, clears a scheduled poll on unmount, and rejects late callbacks", async () => {
    vi.useFakeTimers();
    const imports = extension();
    const first = deferred<ImportJob>();
    imports.getImport.mockReturnValueOnce(first.promise).mockResolvedValueOnce(running("B"));
    const { result, unmount } = renderHook(() => useImportJobs(imports));
    act(() => result.current.open("A"));
    await run(() => result.current.open("B"));
    await run(() => first.resolve(succeeded("A")));
    expect(result.current).toMatchObject({ activeId: "B", job: running("B") });

    const actions = result.current;
    unmount();
    await poll();
    await run(() => {
      actions.start("preview", "Name");
      actions.check();
    });
    expect(imports.getImport.mock.calls).toEqual([["A"], ["B"]]);
    expect(imports.startImport).not.toHaveBeenCalled();
  });

  it("ignores old list responses through StrictMode replay and bridge A/B/A changes", async () => {
    const old = deferred<ImportJob[]>();
    const replay = deferred<ImportJob[]>();
    const a = extension();
    const b = extension();
    a.listImports
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(replay.promise)
      .mockResolvedValue([succeeded("new")]);
    b.listImports.mockResolvedValue([running("B")]);
    const { result, rerender } = renderHook(({ imports }) => useImportJobs(imports), {
      initialProps: { imports: a },
      reactStrictMode: true,
    });

    await run(() => old.resolve([succeeded("old")]));
    expect(result.current.recent).toEqual([]);
    await run(() => rerender({ imports: b }));
    expect(result.current.recent).toEqual([running("B")]);
    await run(() => rerender({ imports: a }));
    await run(() => replay.resolve([succeeded("old")]));
    expect(result.current.recent).toEqual([succeeded("new")]);
  });
});
