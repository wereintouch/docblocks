// The media fullscreen's overlay (the image / the page-frame): the hover's
// entry, the expanded content's viewport share (the proportions stand), and
// the closes (the Escape / the background — the body's scroll restored, no
// doc write).
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, editorContext, openPane } from "./helpers";

const FIXTURE = new URL("./fixtures/upload-test.png", import.meta.url).pathname;
/** The viewport's share the expanded content must not exceed. */
const VIEWPORT_SHARE = 0.8;

/** Pick the slash File and deliver the image fixture (the upload path). */
async function uploadImage(page: Page): Promise<void> {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.locator('[data-slot="docblocks/slash-item"]', { hasText: "File" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(FIXTURE);
}

/** The pane's doc's JSON (the no-write pin). */
async function docJson(page: Page): Promise<string> {
  return page.evaluate(() => JSON.stringify(window.__paneDocs?.a?.toJSON() ?? null));
}

/** The body's scroll lock's state. */
async function bodyOverflow(page: Page): Promise<string> {
  return page.evaluate(() => document.body.style.overflow);
}

test("the image: the hover's fullscreen entry opens the overlay over the viewport's 80% share, the closes restore the page (no doc write)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `media-img-${Math.random().toString(36).slice(2, 8)}`);
    const target = a.locator('[data-testid="doc-a"] [data-slot="docblocks/block-content"]').first();
    await target.click();
    await a.keyboard.type("/file");
    await expect(a.locator('[data-slot="docblocks/slash-menu"]').first()).toBeVisible(SETTLE);
    await uploadImage(a);
    const img = a.locator('img[data-slot="docblocks/image"]');
    await expect(img).toBeVisible(SETTLE);
    const before = await docJson(a);

    // The hover's menu stands over the figure (the reveal's opacity).
    await img.hover();
    const menu = a.locator('[data-slot="docblocks/image-menu"]');
    await expect.poll(async () => menu.evaluate((el) => getComputedStyle(el).opacity), SETTLE).toBe("1");
    const maximize = a.locator('[data-slot="docblocks/image-maximize"]');
    await expect(maximize).toHaveAttribute("aria-label", "Expand the image to fullscreen");
    await maximize.click();

    const overlay = a.locator('[data-slot="docblocks/media-fullscreen-overlay"]');
    await expect(overlay).toBeVisible(SETTLE);
    await expect(overlay).toHaveAttribute("role", "dialog");
    const expanded = overlay.locator('[data-slot="docblocks/image-fullscreen"]');
    await expect(expanded).toBeVisible(SETTLE);
    const box = (await expanded.boundingBox())!;
    const viewport = a.viewportSize()!;
    expect(box.width).toBeLessThanOrEqual(viewport.width * VIEWPORT_SHARE + 1);
    expect(box.height).toBeLessThanOrEqual(viewport.height * VIEWPORT_SHARE + 1);
    // The proportions stand (contain: the rendered size keeps the
    // payload's own aspect ratio).
    const ratio = await expanded.evaluate((el) => {
      const image = el as HTMLImageElement;
      return { natural: image.naturalWidth / image.naturalHeight, rendered: image.clientWidth / image.clientHeight };
    });
    expect(ratio.rendered).toBeCloseTo(ratio.natural, 1);
    // The overlay locks the body's scroll.
    expect(await bodyOverflow(a)).toBe("hidden");

    // The Escape closes it; the scroll stands restored and the doc
    // untouched (a view state, no wire update).
    await a.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0, SETTLE);
    expect(await bodyOverflow(a)).toBe("");
    expect(await docJson(a)).toBe(before);

    // The backdrop's click closes it too (the content's own click keeps
    // it open).
    await img.hover();
    await maximize.click();
    await expect(overlay).toBeVisible(SETTLE);
    await expanded.click();
    await expect(overlay).toBeVisible(SETTLE);
    await a.mouse.click(10, 10);
    await expect(overlay).toHaveCount(0, SETTLE);
  } finally {
    await context.close();
  }
});

test("the page-frame: the hover's entry expands the whole frame's box into the viewport's 80% share (the proportions stand)", async ({
  browser,
}) => {
  const context = await editorContext(browser);
  const a = await context.newPage();
  try {
    await openPane(a, "a", `media-frame-${Math.random().toString(36).slice(2, 8)}`);
    const ids = await a.evaluate(() => {
      const doc = window.__paneDocs?.a ?? null;
      if (doc === null) throw new Error("the pane's doc is not mounted");
      const surface = doc.insertBlock("surface");
      const frame = doc.insertBlock("frame", { title: "alpha" }, { parent: surface });
      doc.setGeometry(frame, { x: 0, y: -20, w: 240, h: 160 });
      const rect = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
      doc.setGeometry(rect, { x: -40, y: -30, w: 100, h: 60 });
      const pageFrame = doc.insertBlock("frame", { frameId: frame });
      return { frame, pageFrame };
    });
    const window0 = a.locator(
      `[data-testid="doc-a"] [data-slot="docblocks/frame-page"][data-block-id="${ids.pageFrame}"] [data-slot="docblocks/frame-page-window"]`
    );
    await expect(window0).toBeVisible(SETTLE);

    // The hover's entry stands over the window (the reveal's opacity).
    await window0.hover();
    const maximize = a.locator('[data-slot="docblocks/frame-page-maximize"]');
    await expect(maximize).toHaveAttribute("aria-label", "Expand the frame to fullscreen");
    await expect
      .poll(
        async () => a.locator('[data-slot="docblocks/frame-page-menu"]').evaluate((el) => getComputedStyle(el).opacity),
        SETTLE
      )
      .toBe("1");
    const before = await docJson(a);
    await maximize.click();

    const overlay = a.locator('[data-slot="docblocks/media-fullscreen-overlay"]');
    await expect(overlay).toBeVisible(SETTLE);
    const expanded = overlay.locator('[data-slot="docblocks/frame-page-fullscreen"]');
    await expect(expanded).toBeVisible(SETTLE);
    const box = (await expanded.boundingBox())!;
    const viewport = a.viewportSize()!;
    expect(box.width).toBeLessThanOrEqual(viewport.width * VIEWPORT_SHARE + 1);
    expect(box.height).toBeLessThanOrEqual(viewport.height * VIEWPORT_SHARE + 1);
    // The frame's whole box is contain-fitted: the 240x160 proportions
    // stand (the whole area, never a clipped window).
    expect(box.width / box.height).toBeCloseTo(240 / 160, 1);
    // One side binds the share (the fit is not an arbitrary size).
    const bindsWidth = Math.abs(box.width - viewport.width * VIEWPORT_SHARE) <= 1;
    const bindsHeight = Math.abs(box.height - viewport.height * VIEWPORT_SHARE) <= 1;
    expect(bindsWidth || bindsHeight).toBe(true);
    // The content's copy stands inside the expanded box (the inert
    // window's parity with the inline one).
    await expect(expanded.locator('[data-slot="docblocks/frame-window-content"]')).toHaveCount(1);

    await a.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0, SETTLE);
    expect(await bodyOverflow(a)).toBe("");
    expect(await docJson(a)).toBe(before);
  } finally {
    await context.close();
  }
});
