// The mention's caret's stand: after the pick (the `@query`'s commit) the
// caret stands right after the chip (not the line's end), and a click over
// the text right of the chip seats the caret at the click (not the line's
// end).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";
import { editorOf } from "./mention-helpers";

/** Seed a paragraph with a mention over "Jane" and the trailing text (the
 * `u1` — the playground's resolved label, "Ada Lovelace", stands DIVERGENT
 * over the run's text, "Jane"). */
async function seedChipWithTail(page: Page, client: "a" | "b"): Promise<string> {
  return page.evaluate((c) => {
    const docs = window.__paneDocs;
    const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
    if (doc === null) throw new Error("the pane's doc is not mounted");
    let block = "";
    doc.transact(() => {
      block = doc.insertBlock("paragraph");
      doc.insertText(block, 0, "Hello Jane Smith");
      doc.setMark(block, 6, 10, { type: "mention", kind: "user", id: "u1" });
    });
    return block;
  }, client);
}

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

test("the pick's caret stands after the chip (the text after the phrase keeps the caret's home)", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "mention-pick-caret");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Hello  Smith");
      });
      return id;
    }, "a");

    // The caret between the two spaces (after "Hello " — the offset 6):
    // the home, then six steps right.
    const inner = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/block-content"]`);
    await inner.click();
    await a.keyboard.press("Control+Home");
    for (let i = 0; i < 6; i += 1) await a.keyboard.press("ArrowRight");

    // The `@` trigger + the query (the playground's user over "Ada").
    await a.keyboard.type("@Ada");
    const picker = a.locator('[data-slot="docblocks/mention-menu"]');
    await expect.poll(async () => picker.getByText("Ada Lovelace").isVisible(), SETTLE).toBe(true);
    await picker.getByText("Ada Lovelace").click();
    await expect(picker).toBeHidden();

    // The commit: the phrase stands the mention (the label's run's text).
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello Ada Lovelace Smith");

    // The typed letter stands right after the chip (the caret's seat over
    // the pick, not the line's end).
    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello Ada LovelaceX Smith");
  } finally {
    await close();
  }
});

test("a click right of the chip seats the caret at the click (not the line's end)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-click-right");
  try {
    const block = await seedChipWithTail(a, "a");
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    await expect(chip).toHaveCount(1);
    const box = (await chip.boundingBox())!;

    // A live caret first (a press into the text before the chip).
    await a.mouse.click(box.x - 40, box.y + box.height / 2);

    // The click at the right edge of the "m" of the word after the chip
    // (1px inside, the browser snaps over the nearest boundary): the
    // word's interior is the report's stand (the space's snap is the
    // browser's own). The fonts' readiness first: the Inter's swap
    // reflows the line's layout, and the measured point would stand over
    // the pre-swap metrics otherwise.
    await a.evaluate(() => document.fonts.ready);
    const point = await a.evaluate((blockId) => {
      const inner = document.querySelector(`[data-block-id="${blockId}"] [data-slot="docblocks/block-content"]`);
      if (inner === null) throw new Error("the inner is not mounted");
      const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const value = node.nodeValue ?? "";
        const index = value.indexOf("Smith");
        if (index === -1) continue;
        const range = document.createRange();
        range.setStart(node, index + 1);
        range.setEnd(node, index + 2);
        const rect = range.getBoundingClientRect();
        return { x: rect.x + rect.width - 1, y: rect.y + rect.height / 2 };
      }
      throw new Error("the text node over 'Smith' was not found");
    }, block);
    await a.mouse.click(point.x, point.y);
    await a.keyboard.type("X");
    // The caret stands at the click (the word's boundary, the browser's
    // snap over the nearest side) — not the line's end, not the chip's side.
    await expect.poll(() => textOf(a, "a", block), SETTLE).toMatch(/^Hello Jane Sm(?:iXth|Xith)$/);
  } finally {
    await close();
  }
});

test("the pick's caret stands after the chip over a MULTI-LINE block", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-pick-caret-multiline");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "alpha\nHello  Smith");
      });
      return id;
    }, "a");

    // The caret to the second line's double space (after "Hello " — the
    // offset 12): the block's end, then six steps left (over "Smith" and
    // the space).
    const inner = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/block-content"]`);
    await inner.click();
    await a.keyboard.press("Control+End");
    for (let i = 0; i < 6; i += 1) await a.keyboard.press("ArrowLeft");

    await a.keyboard.type("@Ada");
    const picker = a.locator('[data-slot="docblocks/mention-menu"]');
    await expect.poll(async () => picker.getByText("Ada Lovelace").isVisible(), SETTLE).toBe(true);
    await picker.getByText("Ada Lovelace").click();
    await expect(picker).toBeHidden();

    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("alpha\nHello Ada Lovelace Smith");

    // The typed letter stands right after the chip (the line's tail keeps
    // the caret's home — not the block's end).
    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("alpha\nHello Ada LovelaceX Smith");
  } finally {
    await close();
  }
});

test("a click right of the chip seats the caret at the click over a MULTI-LINE block", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-click-right-multiline");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "alpha\nHello Jane Smith");
        doc.setMark(id, 12, 16, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");

    // The point at the right edge of the "m" of the "Smith" word (the
    // second line): the character's client rect (a collapsed caret's rect
    // stands no reliable x over the multi-line's pre-wrap node) — the
    // click 1px inside the edge, the caret over the nearest boundary.
    // The fonts' readiness first: the Inter's swap reflows the line's
    // layout, and the measured point would stand over the pre-swap metrics
    // otherwise.
    await a.evaluate(() => document.fonts.ready);
    const point = await a.evaluate((blockId) => {
      const inner = document.querySelector(`[data-block-id="${blockId}"] [data-slot="docblocks/block-content"]`);
      if (inner === null) throw new Error("the inner is not mounted");
      const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const value = node.nodeValue ?? "";
        const index = value.indexOf("Smith");
        if (index === -1) continue;
        const range = document.createRange();
        range.setStart(node, index + 1);
        range.setEnd(node, index + 2);
        const rect = range.getBoundingClientRect();
        return { x: rect.x + rect.width - 1, y: rect.y + rect.height / 2 };
      }
      throw new Error("the text node over 'Smith' was not found");
    }, block);
    await a.mouse.click(point.x, point.y);
    await a.keyboard.type("X");
    // The caret stands at the click (the word's boundary, the browser's
    // snap over the nearest side) — not the line's end, not the chip's side.
    await expect.poll(() => textOf(a, "a", block), SETTLE).toMatch(/^alpha\nHello Jane Sm(?:iXth|Xith)$/);
  } finally {
    await close();
  }
});

test("a click over the line's space right of a line-end chip seats the caret after the chip", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-click-line-end");
  try {
    // The chip stands the line's end (the stored text, "Jane").
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Hello Jane");
        doc.setMark(id, 6, 10, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    await expect(chip).toHaveCount(1);
    const box = (await chip.boundingBox())!;

    // A live caret first (a press into the text before the chip).
    await a.mouse.click(box.x - 40, box.y + box.height / 2);

    // The click over the line's space right of the chip (past its right
    // edge): the typed letter stands after the chip (the line's end over
    // the chip's end — the caret's seat).
    await a.mouse.click(box.x + box.width + 20, box.y + box.height / 2);
    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello JaneX");
  } finally {
    await close();
  }
});
