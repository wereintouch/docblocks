import { describe, expect, it } from "vitest";

import {
  BASELINE_CAPABILITIES,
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

  it("preserves a safe reason code but does not copy other fields into error details", () => {
    const error = toBridgeError({
      code: "validation",
      details: { reason: "computed_column_read_only", extra: "ignored" },
    });
    expect(error.details).toEqual({ reason: "computed_column_read_only" });
    expect(toBridgeError({ code: "validation", details: { reason: true } }).details).toBeUndefined();
  });
});
