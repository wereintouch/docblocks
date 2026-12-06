// The mention chip's clipboard round-trip over the real browser pipeline:
// the copy's html carries the chip's target identity, the paste rebuilds the
// mark (the chip's own DOM attributes stand the same read).
import { type Page, expect, test } from "@playwright/test";

import {
  SETTLE,
  copyShortcut,
  interceptClipboardWrites,
  pasteFromClipboard,
  readClipboardPayload,
  seedClipboardPayload,
  twoPanes,
} from "./helpers";

/** Seed a paragraph with a mention run ("ChipWord" → the doc `d-42`) and a
 * trailing plain run; the block's id. */
async function seedMention(page: Page, client: "a" | "b"): Promise<string> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    let block = "";
    doc.transact(() => {
      block = doc.insertBlock("paragraph");
      doc.insertText(block, 0, "ChipWord trailing");
      doc.setMark(block, 0, 8, { type: "mention", kind: "doc", id: "d-42" });
    });
    return block;
  }, client);
}

/** The doc's mention runs (every block's marked runs, in the doc order). */
function mentionRuns(page: Page): Promise<{ text: string; mention: unknown }[]> {
  return page.evaluate(() => {
    const doc = window.__paneDocs?.b ?? null;
    if (doc === null) return [];
    const json = doc.toJSON();
    const out: { text: string; mention: unknown }[] = [];
    for (const block of Object.values(json.blocks)) {
      if (!("content" in block) || block.content === undefined) continue;
      for (const run of block.content) {
        if (run.marks.mention !== undefined) out.push({ text: run.text, mention: run.marks.mention });
      }
    }
    return out;
  });
}

const chip = (page: Page, client: "a" | "b") =>
  page.locator(`[data-testid="doc-${client}"] [data-slot="docblocks/mention"]`);

test("the chip survives the copy → paste round-trip (the target's id over the clipboard html)", async ({ browser }) => {
  const { a, b, close } = await twoPanes(browser, "clipboard-mention", {
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    // The write capture (the firefox / the webkit stand no clipboard
    // grant: the payload reads back from the intercepted write).
    await interceptClipboardWrites(a);
    const blockA = await seedMention(a, "a");
    await expect(chip(a, "a")).toHaveCount(1);
    await expect(chip(a, "a")).toHaveAttribute("data-mention-id", "d-42");

    // The copy: the block's whole text selected (the document's select-all)
    // and the native copy.
    await a.locator(`[data-block-id="${blockA}"][data-slot="docblocks/block-content"]`).first().click();
    await a.keyboard.press("Control+a");
    await a.keyboard.press(copyShortcut());
    const payload = await readClipboardPayload(a);
    expect(payload.html).toContain('data-mention="doc"');
    expect(payload.html).toContain('data-mention-id="d-42"');

    // The paste into the other pane (the first text block, the caret at the
    // press's stand): the chip re-stands with the same target. The seeded
    // block stands in both panes over the wire — the paste adds one more.
    await expect.poll(async () => (await mentionRuns(b)).length, SETTLE).toBe(1);
    const firstB = b.locator('[data-testid="doc-b"] [data-slot="docblocks/block-content"]').first();
    await firstB.click();
    await seedClipboardPayload(b, { html: payload.html, plain: payload.plain });
    await pasteFromClipboard(b);

    await expect.poll(async () => (await mentionRuns(b)).length, SETTLE).toBe(2);
    expect(await mentionRuns(b)).toEqual([
      { text: "ChipWord", mention: { kind: "doc", id: "d-42" } },
      { text: "ChipWord", mention: { kind: "doc", id: "d-42" } },
    ]);
    await expect(chip(b, "b")).toHaveCount(2);
    expect(await chip(b, "b").nth(1).getAttribute("data-mention-id")).toBe("d-42");
  } finally {
    await close();
  }
});
