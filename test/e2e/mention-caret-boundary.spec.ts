/** The caret's seat over the mention chip's line boundaries: the block's
 * text ends with (or begins with) the mention chip — the zero-width seat's
 * stand over the chip's boundary (the browser's hit test and the caret's
 * render stand over the seat's text, the chip's element slot stands no
 * visible caret).
 */
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, twoPanes } from "./helpers";
import { editorOf } from "./mention-helpers";

const textOf = async (page: Page, client: "a" | "b", blockId: string) =>
  page.evaluate(
    ({ c, id }) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      return doc.getText(id);
    },
    { c: client, id: blockId }
  );

const caretRect = async (page: Page) =>
  page.evaluate(() => {
    const sel = window.getSelection();
    if (sel === null || sel.rangeCount === 0) return null;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
  });

test("a click into the line's space right of a trailing chip stands the visible caret at the chip's edge", async ({
  browser,
}) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-trailing");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Ada Lovelace");
        doc.setMark(id, 0, 12, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    await a.mouse.click(box.x + box.width + 40, box.y + box.height / 2);
    await expect.poll(() => caretRect(a), SETTLE).not.toBeNull();
    const caret = await caretRect(a);
    expect(caret).not.toBeNull();
    const chipRight = Math.round(box.x + box.width);
    // The caret stands at the chip's right edge (the line's space stands no
    // caret of its own — never the line's tail, never the zero rect).
    expect(caret!.x).toBeGreaterThanOrEqual(chipRight - 2);
    expect(caret!.x).toBeLessThanOrEqual(chipRight + 4);
    expect(Math.abs(caret!.y - (box.y + box.height / 2))).toBeLessThan(12);

    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Ada LovelaceX");
  } finally {
    await close();
  }
});

test("a click over the chip's left half stands the caret before the chip", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-leading");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Ada Lovelace");
        doc.setMark(id, 0, 12, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    // The live caret's stand (a press into the line's head), then the
    // left half's press.
    await a.mouse.click(box.x - 10, box.y + box.height / 2);
    await a.mouse.click(box.x + 2, box.y + box.height / 2);
    await expect.poll(() => caretRect(a), SETTLE).not.toBeNull();
    const caret = await caretRect(a);
    expect(caret).not.toBeNull();
    const chipLeft = Math.round(box.x);
    expect(caret!.x).toBeGreaterThanOrEqual(chipLeft - 4);
    expect(caret!.x).toBeLessThanOrEqual(chipLeft + 2);

    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("XAda Lovelace");
  } finally {
    await close();
  }
});

test("a Backspace over the trailing chip's seat deletes the chip (one step)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-backspace");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Ada Lovelace");
        doc.setMark(id, 0, 12, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    await a.mouse.click(box.x + box.width + 40, box.y + box.height / 2);
    await expect(chip).toHaveCount(1);
    await a.keyboard.press("Backspace");
    // The chip's atomic deletion over the seat's stand (the seat's
    // zero-width character stands no deletion of its own).
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("");
    await expect(chip).toHaveCount(0);
  } finally {
    await close();
  }
});

test("a Delete over the leading chip's seat deletes the chip (one step)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-delete");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Ada Lovelace x");
        doc.setMark(id, 0, 12, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    await a.mouse.click(box.x - 10, box.y + box.height / 2);
    await a.keyboard.press("Delete");
    // The leading chip's atomic deletion (the trailing text's stand).
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe(" x");
    await expect(chip).toHaveCount(0);
  } finally {
    await close();
  }
});

test("a chip's first click over an unfocused editor seats the caret (the trailing side)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-first-click-trailing");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Hello Jane Smith");
        doc.setMark(id, 6, 10, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    // The unfocused editor (the press stands over the page's chrome — the
    // editor's focus is absent over the first open).
    await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await expect
      .poll(async () => (await a.evaluate(() => document.activeElement?.tagName)) ?? null, SETTLE)
      .toBe("BODY");

    // The first click over the chip's right half: the editor's focus + the
    // caret's seat in one press (the plain text's click's parity — no dead
    // zone over the island).
    await a.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
    const activeSlot = await a.evaluate(() =>
      document.activeElement instanceof Element
        ? (document.activeElement.closest("[data-slot]")?.getAttribute("data-slot") ?? null)
        : null
    );
    expect(activeSlot, "the editor's focus over the first click's stand").toBe("docblocks/page");

    // The typed letter commits past the chip (the stored text's stand).
    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("Hello JaneX Smith");
  } finally {
    await close();
  }
});

test("a chip's first click over an unfocused editor seats the caret (the leading side)", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "mention-boundary-first-click-leading");
  try {
    const block = await a.evaluate((c) => {
      const docs = window.__paneDocs;
      const doc = (c === "a" ? docs?.a : docs?.b) ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      let id = "";
      doc.transact(() => {
        id = doc.insertBlock("paragraph");
        doc.insertText(id, 0, "Jane Smith");
        doc.setMark(id, 0, 4, { type: "mention", kind: "user", id: "u1" });
      });
      return id;
    }, "a");
    await a.evaluate(() => document.fonts.ready);
    const chip = editorOf(a, "a").locator(`[data-block-id="${block}"] [data-slot="docblocks/mention"]`);
    const box = (await chip.boundingBox())!;

    await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await expect
      .poll(async () => (await a.evaluate(() => document.activeElement?.tagName)) ?? null, SETTLE)
      .toBe("BODY");

    // The first click over the chip's left half: the caret seats before the
    // chip — the typed letter commits before it.
    await a.mouse.click(box.x + box.width * 0.2, box.y + box.height / 2);
    const activeSlot = await a.evaluate(() =>
      document.activeElement instanceof Element
        ? (document.activeElement.closest("[data-slot]")?.getAttribute("data-slot") ?? null)
        : null
    );
    expect(activeSlot, "the editor's focus over the first click's stand").toBe("docblocks/page");

    await a.keyboard.type("X");
    await expect.poll(() => textOf(a, "a", block), SETTLE).toBe("XJane Smith");
  } finally {
    await close();
  }
});
