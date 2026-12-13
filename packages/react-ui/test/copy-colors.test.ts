import { describe, expect, it } from "vitest";

import { segmentOf } from "../src/editing/cross-copy";

describe("clipboard color marks", () => {
  it.each(["#aBc123", "#A1b2C3d4"])("exports valid hex color and highlight %s", (value) => {
    const result = segmentOf([{ text: "text", marks: { color: { value }, highlight: { value } } }], 0, 4);
    expect(result).toEqual({
      text: "text",
      html: `<span style="background-color: ${value}"><span style="color: ${value}">text</span></span>`,
    });
  });

  it("preserves each valid mark independently when the other is invalid", () => {
    const runs = [
      { text: "a", marks: { color: { value: "#123456" }, highlight: { value: "red" } } },
      { text: "b", marks: { color: { value: "red" }, highlight: { value: "#abcdef" } } },
    ];
    expect(segmentOf(runs, 0, 2).html).toBe(
      '<span style="color: #123456">a</span><span style="background-color: #abcdef">b</span>'
    );
  });

  it.each(["#abc", "red", "#123456; background: red", '" onmouseover="alert(1)', "#123456789"])(
    "omits invalid color and highlight %s while preserving other marks",
    (value) => {
      const result = segmentOf([{ text: "text", marks: { bold: true, color: { value }, highlight: { value } } }], 0, 4);
      expect(result).toEqual({ text: "text", html: "<strong>text</strong>" });
    }
  );
});
