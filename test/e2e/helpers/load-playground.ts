import type { Page, Request } from "@playwright/test";

/** A network change can interrupt a bootstrap module even when the HTML loads.
 * Retry only that pre-mount failure, never an editor action or a relay assertion. */
async function loadPlayground(page: Page, url: string, timeout?: number): Promise<void> {
  const deadline = timeout === undefined ? undefined : Date.now() + timeout;
  let failedModule: string | undefined;
  const onFailed = (request: Request): void => {
    if (
      request.resourceType() === "script" &&
      request.failure()?.errorText === "net::ERR_NETWORK_CHANGED" &&
      !request.serviceWorker() &&
      request.frame() === page.mainFrame()
    ) {
      const moduleUrl = new URL(request.url());
      if (moduleUrl.origin === new URL(page.url()).origin) failedModule = moduleUrl.pathname;
    }
  };
  page.on("requestfailed", onFailed);
  try {
    for (let attempt = 0; ; attempt++) {
      failedModule = undefined;
      await page.goto(url, { timeout: deadline === undefined ? undefined : Math.max(1, deadline - Date.now()) });
      if (!failedModule || !(await page.locator("#root:empty").count())) return;
      if (attempt === 1) throw new Error(`Network changed again while loading playground module: ${failedModule}`);
      console.warn(`Network changed while loading playground module; retrying initial navigation: ${failedModule}`);
    }
  } finally {
    page.off("requestfailed", onFailed);
  }
}

export { loadPlayground };
