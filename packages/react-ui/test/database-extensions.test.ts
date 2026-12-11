import { describe, expect, it } from "vitest";

import { BASELINE_CAPABILITIES, DBX_DESCRIPTOR, getDatabaseExtension, toBridgeError } from "../src/database/bridge";
import type { HistoryExtension } from "../src/database/bridge";

const history: HistoryExtension = {
  getInverse: async () => ({ token: "private", expiresAt: "2030-01-01T00:00:00Z" }),
  reverse: async () => {
    throw new Error("not invoked");
  },
};

describe("optional database extensions", () => {
  it("returns the original section only with its capability and complete method set", () => {
    const capabilities = new Set([DBX_DESCRIPTOR.history.capability]);
    expect(getDatabaseExtension(undefined, capabilities, "history")).toBeUndefined();
    expect(getDatabaseExtension({ history }, new Set(BASELINE_CAPABILITIES), "history")).toBeUndefined();
    expect(
      getDatabaseExtension(
        { history: { ...history, reverse: undefined } as unknown as HistoryExtension },
        capabilities,
        "history"
      )
    ).toBeUndefined();
    expect(getDatabaseExtension({ history }, capabilities, "history")).toBe(history);
  });

  it("preserves a safe reason code but does not copy other fields into error details", () => {
    const error = toBridgeError({
      code: "validation",
      details: { reason: "computed_column_read_only", extra: "ignored" },
    });
    expect(error.details).toEqual({ reason: "computed_column_read_only" });
    expect(toBridgeError({ code: "validation", details: { reason: true } }).details).toBeUndefined();
  });
});
