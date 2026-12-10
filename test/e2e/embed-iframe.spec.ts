// The same-origin fixture's iframe: the default sandbox's rendered stand
// (the maximally restrictive empty sandbox — no scripts, opaque origin), and
// the text's press's focus's move out of the frame (the caret's re-seat).
import { expect, test } from "@playwright/test";

import { RELAY, SETTLE, expectStays } from "./helpers";
import { loadPlayground } from "./helpers/load-playground";

test("the embed's default sandbox renders the restrictive stand (the empty sandbox attr; the frame content stands inert)", async ({
  page,
}) => {
  await loadPlayground(page, `/?client=a&syncUrl=${RELAY}/sandbox-embed-${Math.random().toString(36).slice(2, 8)}`);
  await expect(page.getByTestId("status-a")).toHaveText("connected");

  // Insert an embed pointing at the playground-served same-origin fixture
  // (Vite's public dir) as an ABSOLUTE http URL (the write gate's stand —
  // the src must be an absolute http/https). The fixture is a static page
  // with no scripts: the test asserts the rendered sandbox policy, not any
  // script behavior. An interactive / same-origin embed is the consumer's
  // explicit `embedSandbox` grant (covered by the unit's policy tests).
  const fixtureUrl = await page.evaluate(() => new URL("sandbox-test-embed.html", window.location.href).href);
  const embedId = await page.evaluate(
    ({ fixtureUrl }) => window.__paneDocs!.a!.insertBlock("embed", { kind: "iframe", src: fixtureUrl }),
    { fixtureUrl }
  );

  const iframe = page.locator(`[data-block-id="${embedId}"] iframe[data-slot="docblocks/embed"]`);
  await expect(iframe).toHaveCount(1, SETTLE);
  await expect(iframe).toHaveAttribute("src", fixtureUrl, SETTLE);

  // The default policy stands the empty-string sandbox — the maximally
  // restrictive value (no scripts, opaque origin, no parent reach). The
  // attribute holds across the settle window (no silent re-grant).
  await expect(iframe).toHaveAttribute("sandbox", "", SETTLE);
  await expectStays(async () => {
    await expect(iframe).toHaveAttribute("sandbox", "");
  });

  // The frame loads and its static content renders (a sandboxed frame
  // still mounts its document; only its capabilities stand restricted).
  await expect(
    page.frameLocator(`[data-block-id="${embedId}"] iframe`).getByText("Sandbox test embed body")
  ).toBeVisible(SETTLE);
});

test("a text's press after the iframe's focus stands the focus's move out of the frame (the caret's re-seat)", async ({
  page,
}) => {
  const room = `embed-iframe-focus-${Math.random().toString(36).slice(2, 8)}`;
  await loadPlayground(page, `/?client=a&syncUrl=${RELAY}/${room}`);
  await expect(page.getByTestId("status-a")).toHaveText("connected");

  // The same-origin fixture's embed (the frame's document's focus's
  // stand — the click's seat stands the frame's focus).
  const fixtureUrl = await page.evaluate(() => new URL("sandbox-test-embed.html", window.location.href).href);
  const textId = await page.evaluate((fixtureUrl) => {
    const doc = window.__paneDocs!.a!;
    doc.insertBlock("embed", { kind: "iframe", src: fixtureUrl });
    return doc.insertBlock("paragraph");
  }, fixtureUrl);
  const iframe = page.locator('[data-block-type="embed"] iframe[data-slot="docblocks/embed"]');
  await expect(iframe).toHaveCount(1, SETTLE);
  await expect(iframe).toBeVisible(SETTLE);

  // The click inside the iframe: the frame's document stands focused (the
  // parent's activeElement stands the iframe element).
  await iframe.click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName === "IFRAME"), SETTLE).toBe(true);

  // A single press over a text inner: the focus's move out of the frame
  // stands (the mousedown's default — the editor's mousedown suppression
  // would leave the document unfocused: the caret's seat over the unfocused
  // document, no visible caret, the keys' no-stand). The focus lands in
  // the editor (the shared page container or the inner — the span model's
  // focus stand), and the caret seats in the inner.
  const inner = page.locator(`[data-block-id="${textId}"] [data-slot="docblocks/block-content"]`).first();
  await inner.click();
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.activeElement instanceof HTMLElement &&
            (document.activeElement.closest('[data-slot="docblocks/block-content"]') !== null ||
              document.activeElement.closest('[data-slot="docblocks/page"]') !== null)
        ),
      SETTLE
    )
    .toBe(true);

  // The caret's stand: the collapsed selection over the inner (the keys'
  // reach stands).
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const selection = window.getSelection();
          return (
            selection !== null &&
            selection.rangeCount > 0 &&
            selection.isCollapsed &&
            (selection.anchorNode instanceof Element
              ? selection.anchorNode.closest('[data-slot="docblocks/block-content"]')
              : null) !== null
          );
        }),
      SETTLE
    )
    .toBe(true);

  // The keys' reach: the type lands over the inner (the pre-fix's stand was
  // the frame's focus — the type's no-stand over the parent).
  await page.keyboard.type("Focus after iframe");
  await expect(inner).toHaveText("Focus after iframe", SETTLE);
});
