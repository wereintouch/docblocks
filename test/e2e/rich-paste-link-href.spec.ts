// The rich `text/html` paste's link's href's stand: the
// relative's path (the external source's link over the site's relative url
// — the href never drops silently) keeps the `link` mark over the paste
// (the core's public link's contract over the paste's gate: the web's URL,
// the protocol-relative, the relative, the `mailto:` / the `tel:` stand the
// mark; the `javascript:`'s degrade keeps the text without the mark). The
// engine's clipboard serializes the copied html over the absolute urls (the
// browser's own copy's stand: the relative's path resolves over the page's
// origin), so the path's tail is the pin.
import { type Page, expect, test } from "@playwright/test";

import { SETTLE, pasteFromClipboard, seedClipboardPayload, twoPanes } from "./helpers";

/** The inner contenteditables of the pane's text blocks, in order. */
function inners(page: Page, client: "a" | "b") {
  return page.locator(`[data-testid="doc-${client}"] [data-slot="docblocks/block-content"]`);
}

/** Seeds the page's paste payload with the given formats (the engine's clipboard's stand over the helpers' seed). */
async function seedClipboard(page: Page, formats: Record<string, string>): Promise<void> {
  await seedClipboardPayload(page, { html: formats["text/html"], plain: formats["text/plain"] });
}

/** The pane's root children ids (the harness exposes the live docs). */
function rootIds(page: Page, client: "a" | "b"): Promise<string[]> {
  return page.evaluate((c) => {
    const doc = window.__paneDocs?.[c];
    if (doc === undefined || doc === null) return [];
    return doc.getChildren(doc.meta.id);
  }, client);
}

/** The block's text in the pane's realm. */
function textOf(page: Page, client: "a" | "b", id: string) {
  return page.evaluate(
    ([c, id]) => {
      const doc = window.__paneDocs?.[c];
      if (doc === undefined || doc === null) return "";
      return doc.getText(id as string);
    },
    [client, id] as const
  );
}

test("the rich paste's relative href stands the link's mark (the other scheme degrades to the text)", async ({
  browser,
}) => {
  const { a, b, close } = await twoPanes(browser, "rich-paste-relative-href", {
    permissions: ["clipboard-read", "clipboard-write"],
  });
  try {
    const firstA = inners(a, "a").first();
    await firstA.click();
    await seedClipboard(a, {
      "text/html": '<p>see <a href="/article/1">the article</a> and <a href="javascript:alert(1)">bad</a></p>',
      "text/plain": "see the article and bad",
    });
    await pasteFromClipboard(a);

    const paraId = (await rootIds(a, "a"))[0]!;
    await expect.poll(async () => textOf(a, "a", paraId), SETTLE).toBe("see the article and bad");
    const runs = await a.evaluate((id) => {
      const doc = window.__paneDocs?.a;
      if (doc === undefined || doc === null) return [];
      return (doc.getRuns(id) ?? []).map((run) => ({
        text: run.text,
        href: (run.marks.link as { href?: string } | undefined)?.href ?? null,
      }));
    }, paraId);
    expect(runs.map((run) => run.text)).toEqual(["see ", "the article", " and bad"]);
    expect(runs[1]!.href).not.toBeNull();
    expect(runs[1]!.href!.endsWith("/article/1")).toBe(true);
    expect(runs[0]!.href).toBeNull();
    expect(runs[2]!.href).toBeNull();

    // The other pane converges (the mark stands over the wire — the path's
    // tail's pin, the origin's stand over the engine's serialization).
    await expect
      .poll(
        async () =>
          b.evaluate((id) => {
            const doc = window.__paneDocs?.b;
            if (doc === undefined || doc === null) return null;
            return (doc.getRuns(id) ?? []).map(
              (run) => (run.marks.link as { href?: string } | undefined)?.href ?? null
            );
          }, paraId),
        SETTLE
      )
      .toEqual([null, expect.stringMatching(/\/article\/1$/), null]);
  } finally {
    await close();
  }
});
