import type { Page, Request } from "@playwright/test";

/** A network change can interrupt the initial document or one of its bootstrap modules.
 * Retry only that pre-mount failure, never an editor action or a relay assertion. */
async function loadPlayground(page: Page, url: string, timeout?: number): Promise<void> {
  const deadline = timeout === undefined ? undefined : Date.now() + timeout;
  let navigation: Request | undefined;
  let failedModule: string | undefined;
  const onRequest = (request: Request): void => {
    if (request.isNavigationRequest()) navigation ??= request;
  };
  const onFailed = (request: Request): void => {
    if (!networkChanged(request)) return;
    if (request.resourceType() === "script" && !request.serviceWorker() && request.frame() === page.mainFrame()) {
      const moduleUrl = new URL(request.url());
      if (moduleUrl.origin === new URL(page.url()).origin) failedModule = moduleUrl.pathname;
    }
  };
  page.on("request", onRequest);
  page.on("requestfailed", onFailed);
  try {
    for (let attempt = 0; ; attempt++) {
      navigation = undefined;
      failedModule = undefined;
      try {
        await page.goto(url, { timeout: deadline === undefined ? undefined : Math.max(1, deadline - Date.now()) });
      } catch (error) {
        if (attempt !== 0 || !networkChanged(navigation)) throw error;
        console.warn("Network changed while loading the playground document; retrying initial navigation");
        continue;
      }
      if (!failedModule || !(await page.locator("#root:empty").count())) return;
      if (attempt === 1) throw new Error(`Network changed again while loading playground module: ${failedModule}`);
      console.warn(`Network changed while loading playground module; retrying initial navigation: ${failedModule}`);
    }
  } finally {
    page.off("request", onRequest);
    page.off("requestfailed", onFailed);
  }
}

function networkChanged(request: Request | undefined): boolean {
  return request?.failure()?.errorText === "net::ERR_NETWORK_CHANGED";
}

export { loadPlayground };
