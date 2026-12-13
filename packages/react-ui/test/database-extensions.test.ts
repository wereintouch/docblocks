import { describe, expect, it } from "vitest";

import {
  BASELINE_CAPABILITIES,
  BridgeError,
  DBX_DESCRIPTOR,
  getDatabaseExtension,
  toBridgeError,
  validateProtocolDescriptor,
} from "../src/database/bridge";
import type { DatabaseProjection, HistoryExtension, ProtocolDescriptor } from "../src/database/bridge";

const history: HistoryExtension = {
  getInverse: async () => ({ token: "private", expiresAt: "2030-01-01T00:00:00Z" }),
  reverse: async () => {
    throw new Error("not invoked");
  },
};

describe("optional database extensions", () => {
  it("accepts only the requested projection, including the classic default", () => {
    const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
    const classic: ProtocolDescriptor = {
      protocolVersion: 2,
      capabilities: BASELINE_CAPABILITIES,
      limits: {
        maxFilterDepth: 4,
        maxFilterTerms: 50,
        maxPageSize: 200,
        maxBatchOps: 100,
        maxRequestBytes: 1024,
        maxFrameBytes: 1024,
        maxSubscriptions: 20,
      },
      operationRetentionSeconds: 100,
      retryHorizonSeconds: 10,
    };
    const projected = { ...classic, projection: offer };
    expect(validateProtocolDescriptor(classic)).toEqual(new Set(BASELINE_CAPABILITIES));
    expect(validateProtocolDescriptor(projected, offer)).toEqual(new Set(BASELINE_CAPABILITIES));
    const bad = { revision: "DBX/1", scalarProfile: "other" } as unknown as DatabaseProjection;
    for (const [descriptor, expected] of [
      [projected, undefined],
      [classic, offer],
      [{ ...classic, projection: bad }, offer],
      [{ ...classic, projection: bad }, bad],
    ] as const) {
      expect(() => validateProtocolDescriptor(descriptor, expected)).toThrow(
        expect.objectContaining({ code: "protocol_mismatch" })
      );
    }
  });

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

  it("hides unknown rejection data without coercing it and retains typed errors", () => {
    const typed = new BridgeError("validation", "Visible diagnostic");
    expect(toBridgeError(typed)).toBe(typed);
    const hostile = {
      toString: () => {
        throw new Error("coerced");
      },
    };
    for (const rejection of [new Error("private stack"), "private string", null, undefined, hostile]) {
      const error = toBridgeError(rejection);
      expect(error).toMatchObject({ code: "unavailable", message: "The request failed." });
      expect(error).not.toHaveProperty("cause");
    }
  });

  it("normalizes transport hints without retaining the private response", () => {
    const response = {
      code: "validation",
      message: "The request failed.",
      status: 422,
      details: { reason: "invalid_value", path: "ops.0.cells.label", retryAfter: 2, context: "private" },
    };
    const error = toBridgeError(response);
    expect(error).toMatchObject({ path: "ops.0.cells.label", retryAfter: 2, details: { reason: "invalid_value" } });
    expect(error).not.toHaveProperty("cause");
    expect(error).not.toHaveProperty("status");
    expect(error.details).not.toHaveProperty("context");
    expect(toBridgeError({ ...response, path: "label", retryAfter: 0 })).toMatchObject({
      path: "label",
      retryAfter: 0,
    });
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
