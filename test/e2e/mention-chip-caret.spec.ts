// The mention chip's click over a live caret: the caret seats on the half the
// press lands on (the right half — after the chip, the end of the word; the
// left half — before it). The first click over an unfocused editor is the
// editing surface's focus's entry (the plain text's click's parity — the
// unfocused editor's first click stands the seat's pin), and a drag keeps
// its range.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";
import { editorOf } from "./mention-helpers";

/** Seed a paragraph "Hello Jane" with the mention over the name (`u1` — the
 * playground's resolved label, "Ada Lovelace", stands DIVERGENT over the
 * run's text, so the type's commit must keep the stored text, never the
 * display's label). */
async function seedChip(page: Page, client: "a" | "b"): Promise<string> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    let block = "";
    doc.transact(() => {
      block = doc.insertBlock("paragraph");
      doc.insertText(block, 0, "Hello Jane");
      doc.setMark(block, 6, 10, { type: "mention", kind: "user", id: "u1" });
    });
    return block;
  }, client);
}

/** The block's text from the doc. */
function textOf(page: Page, client: "a" | "b", block: string): Promise<string | null> {
  return page.evaluate(
    ({ c, id }) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) return null;
      return doc.getText(id);
    },
    { c: client, id: block }
  );
}

test("the chip's click seats the caret on the pressed side", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-chip-caret");
  try {
    const block = await seedChip(a, "a");
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    await expect(chip).toHaveCount(1);
    const box = (await chip.boundingBox())!;

    // A live caret first (the press over a focused editing surface): the
    // text's start.
    await a.mouse.click(box.x - 40, box.y + box.height / 2);

    // The right half: the caret lands after the chip — the typed letters
    // stand past the label (the mention run itself stays: the stored text
    // keeps the insertion-time label, the display stands the live one).
    await a.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello JaneX");
    await expect(chip).toHaveCount(1);
    await expect(chip).toHaveText("Ada Lovelace");

    // The left half: the caret lands before the chip.
    const box2 = (await chip.boundingBox())!;
    await a.mouse.click(box2.x + box2.width * 0.2, box2.y + box2.height / 2);
    await a.keyboard.type("Y");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello YJaneX");
    await expect(chip).toHaveText("Ada Lovelace");

    // A drag whose release lands over the chip keeps its range (the press
    // started in the text — the chip records no press of its own).
    await a.mouse.move(box2.x - 30, box2.y + box2.height / 2);
    await a.mouse.down();
    await a.mouse.move(box2.x + box2.width * 0.8, box2.y + box2.height / 2, { steps: 6 });
    await a.mouse.up();
    const selected = await a.evaluate(() => window.getSelection()?.toString() ?? "");
    expect(selected).not.toBe("");
  } finally {
    await close();
  }
});
