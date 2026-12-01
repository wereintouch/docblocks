import { describe, expect, it } from "vitest";

import { validateDoc } from "../src/schema";
import { withBlock } from "./canvas.helpers";

describe("strict validation (validateDoc) — the connector's fixed sectors", () => {
  it("checks the connector's fixed sectors (the canvas branch)", () => {
    const conn = (sectors: unknown) =>
      validateDoc(
        withBlock("c1", { type: "connector", attrs: { start: { blockId: "f1" }, end: { blockId: "sh1" }, sectors } })
      );
    // The valid shape: the axis + the offset + the from / to pairs.
    const ok = conn([
      { axis: "h", offset: 40, from: [0, 40], to: [100, 40] },
      { axis: "v", offset: 100, from: [100, 40], to: [100, 120] },
    ]);
    expect(ok).toEqual([]);
    // The non-array attr is rejected (the registry's array kind stands the
    // array check; the object's shape stands over the canvas branch).
    const notArray = conn({ axis: "h" });
    expect(notArray.some((e) => e.path === "blocks.c1.attrs.sectors")).toBe(true);
    // A non-object entry.
    const scalar = conn([42]);
    expect(scalar.some((e) => e.path === "blocks.c1.attrs.sectors[0]")).toBe(true);
    // The bad axis / offset.
    const badAxis = conn([{ axis: "z", offset: 0, from: [0, 0], to: [1, 0] }]);
    expect(badAxis.some((e) => e.path === "blocks.c1.attrs.sectors[0].axis")).toBe(true);
    const badOffset = conn([{ axis: "h", offset: "x", from: [0, 0], to: [1, 0] }]);
    expect(badOffset.some((e) => e.path === "blocks.c1.attrs.sectors[0].offset")).toBe(true);
    // The from / to must be [x, y] pairs of finite numbers.
    const badFrom = conn([{ axis: "h", offset: 0, from: [0], to: [1, 0] }]);
    expect(badFrom.some((e) => e.path === "blocks.c1.attrs.sectors[0].from")).toBe(true);
    const badTo = conn([{ axis: "h", offset: 0, from: [0, 0], to: [Number.NaN, 0] }]);
    expect(badTo.some((e) => e.path === "blocks.c1.attrs.sectors[0].to")).toBe(true);
  });

});
