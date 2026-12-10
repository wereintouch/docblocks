import { type BrowserContext, type Page, test as base } from "@playwright/test";
import { writeFile } from "node:fs/promises";

import { editorContext, openPane } from "./harness";
import { observePeerSockets, snapshotPeer } from "./peer-diagnostics";
import { RELAY } from "./wire";

type PeerPair = (seed: string, options?: { settle?: { timeout: number } }) => Promise<{ a: Page; b: Page }>;

const test = base.extend<{ peerPair: PeerPair }>({
  peerPair: async ({ browser }, use, testInfo) => {
    const contexts: BrowserContext[] = [];
    let a: Page | undefined;
    let b: Page | undefined;
    let socketsA: ReturnType<typeof observePeerSockets> = [];
    let socketsB: ReturnType<typeof observePeerSockets> = [];
    let opened = false;
    try {
      await use(async (seed, options) => {
        if (opened) throw new Error("peerPair can only be opened once per test");
        opened = true;
        const room = `${seed}-${Math.random().toString(36).slice(2, 8)}`;
        const contextA = await editorContext(browser);
        contexts.push(contextA);
        const contextB = await editorContext(browser);
        contexts.push(contextB);
        a = await contextA.newPage();
        b = await contextB.newPage();
        socketsA = observePeerSockets(a, `${RELAY}/${room}`);
        socketsB = observePeerSockets(b, `${RELAY}/${room}`);
        await openPane(a, "a", room, options);
        await openPane(b, "b", room, options);
        return { a, b };
      });
    } finally {
      if (opened && testInfo.status !== testInfo.expectedStatus) {
        try {
          const [paneA, paneB] = await Promise.all([snapshotPeer(a, "a"), snapshotPeer(b, "b")]);
          const path = testInfo.outputPath("peer-diagnostics.json");
          await writeFile(
            path,
            JSON.stringify({ a: { ...paneA, sockets: socketsA }, b: { ...paneB, sockets: socketsB } }, null, 2)
          );
          testInfo.attachments.push({ name: "peer-diagnostics", contentType: "application/json", path });
        } catch {
          console.error("Could not save peer diagnostics");
        }
      }
      await Promise.all(
        contexts.map((context) =>
          context.close().catch((error: unknown) => {
            if (testInfo.status === testInfo.expectedStatus) throw error;
            console.error("Could not close peer context after failure");
          })
        )
      );
    }
  },
});

export { test };
