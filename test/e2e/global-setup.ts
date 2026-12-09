// Render the catalog before workers start competing for the dev server's
// on-demand transforms. Syntax highlighting and Mermaid preview exercise
// lazy dependencies that the initial document paint does not cover.
import { type FullConfig, chromium, expect } from "@playwright/test";

import { loadPlayground } from "./helpers/load-playground";

const RELAY = `ws://localhost:${process.env.DOCBLOCKS_RELAY_PORT ?? "5199"}`;
const WARMUP = { timeout: 30_000 };

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = (config.projects?.[0]?.use?.baseURL as string | undefined) ?? "http://localhost:5173";
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    const room = `warmup-${crypto.randomUUID()}`;
    await loadPlayground(page, `${baseURL}/?client=a&catalog=1&syncUrl=${RELAY}/${room}`, 60_000);
    await expect(page.getByTestId("status-a")).toHaveText("connected", WARMUP);

    await expect(
      page.locator('[data-language="python"] [data-slot="docblocks/code-highlight"] .hljs-keyword').first()
    ).toBeAttached(WARMUP);

    const mermaid = page.locator('[data-block-type="code"][data-language="mermaid"]');
    await mermaid.hover(WARMUP);
    await mermaid.locator('[data-mermaid-mode-button="preview"]').click(WARMUP);
    await expect(mermaid.locator('[data-slot="docblocks/mermaid-diagram"] svg')).toBeVisible(WARMUP);
  } finally {
    await browser.close();
  }
}
