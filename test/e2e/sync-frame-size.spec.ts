import { expect, test } from "@playwright/test";

import { RELAY, expectStays } from "./helpers";

const MAX_FRAME_BYTES = 16 * 1024 * 1024;
const OVERSIZED_FRAME_BYTES = MAX_FRAME_BYTES + 1;
// A sync step2 frame carrying the two-byte empty Yjs update.
const EMPTY_SYNC_STEP2 = Buffer.from([0, 1, 2, 0, 0]);

test("a delayed sync frame rejection leaves the pane empty until a successful retry", async ({ page }) => {
  const syncUrl = `${RELAY}/frame-size`;
  let rejectNext = true;
  let rejectBootstrap = (): void => undefined;
  const rejectionReady = new Promise<void>((resolve) => {
    rejectBootstrap = resolve;
  });
  let openRetry = (): void => undefined;
  const retryReady = new Promise<void>((resolve) => {
    openRetry = resolve;
  });
  await page.routeWebSocket(syncUrl, async (socket) => {
    if (!rejectNext) await retryReady;
    let responded = false;
    socket.onMessage(async () => {
      if (responded) return;
      responded = true;
      if (rejectNext) {
        // A live update can arrive while the room's step2 reply is still pending.
        socket.send(Buffer.from([0, 2, 2, 0, 0]));
        await rejectionReady;
        rejectNext = false;
        socket.send(Buffer.alloc(OVERSIZED_FRAME_BYTES));
      } else {
        socket.send(EMPTY_SYNC_STEP2);
      }
    });
  });

  await page.goto(`/?client=a&syncUrl=${encodeURIComponent(syncUrl)}`);

  const status = page.getByTestId("status-a");
  const doc = page.getByTestId("doc-a");
  const emptyPage = doc.locator('[data-slot="docblocks/empty-page"]');
  await expect(status).toHaveText("connected");
  // A live update alone cannot establish that the room is empty.
  await expectStays(() => expect(emptyPage).toBeVisible());
  rejectBootstrap();
  await expect(status).toHaveText(
    `disconnected: sync frame too large (${OVERSIZED_FRAME_BYTES} bytes; limit ${MAX_FRAME_BYTES} bytes)`
  );
  await expect(status).toBeVisible();
  await expect(status).toHaveAttribute("data-connected", "false");

  await expectStays(() => expect(emptyPage).toBeVisible());

  try {
    await page.getByTestId("reconnect-a").click();
    await expect(status).toHaveText("disconnected");
  } finally {
    openRetry();
  }
  await expect(status).toHaveText("connected");
  const paragraphs = doc.locator('[data-slot="docblocks/block"][data-block-type="paragraph"]');
  await expectStays(() => expect(paragraphs).toHaveCount(1));
});
