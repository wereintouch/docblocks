import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("PDF worker availability probe", () => {
  it.each([
    ["network failure", () => Promise.reject(new Error("network")), true],
    ["HTTP 404", () => Promise.resolve({ ok: false }), true],
    ["HTTP success", () => Promise.resolve({ ok: true }), false],
  ])("handles %s", async (_label, response, warns) => {
    const fetchMock = vi.fn(() => response());
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", fetchMock);

    await import("../src/pdf/pdf-worker");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledWith(expect.anything(), { method: "HEAD" });
    const probeWarnings = warning.mock.calls.filter(([message]) =>
      String(message).includes("docblocks: the pdf worker asset is unreachable")
    );
    expect(probeWarnings).toHaveLength(warns ? 1 : 0);
    if (warns) expect(probeWarnings[0]?.[0]).toContain("native viewer fallback");
  });
});
