import { type Page } from "@playwright/test";

interface SocketEvent {
  at: number;
  event: "created" | "sent" | "received" | "close" | "error";
  bytes?: number;
}

interface SocketTrace {
  kind: "main" | "master";
  events: SocketEvent[];
}

function observePeerSockets(page: Page, roomUrl: string): SocketTrace[] {
  const sockets: SocketTrace[] = [];
  page.on("websocket", (socket) => {
    const url = socket.url();
    if (url !== roomUrl && url !== `${roomUrl}-master`) return;
    const trace: SocketTrace = {
      kind: url === roomUrl ? "main" : "master",
      events: [{ at: Date.now(), event: "created" }],
    };
    if (sockets.length === 16) sockets.shift();
    sockets.push(trace);
    const record = (event: SocketEvent) => {
      if (trace.events.length === 128) trace.events.shift();
      trace.events.push(event);
    };
    socket.on("framesent", ({ payload }) =>
      record({
        at: Date.now(),
        event: "sent",
        bytes: typeof payload === "string" ? Buffer.byteLength(payload) : payload.length,
      })
    );
    socket.on("framereceived", ({ payload }) =>
      record({
        at: Date.now(),
        event: "received",
        bytes: typeof payload === "string" ? Buffer.byteLength(payload) : payload.length,
      })
    );
    socket.on("close", () => record({ at: Date.now(), event: "close" }));
    socket.on("socketerror", () => record({ at: Date.now(), event: "error" }));
  });
  return sockets;
}

async function snapshotPeer(page: Page | undefined, client: "a" | "b") {
  if (!page || page.isClosed()) return { unavailable: true };
  try {
    return await page.evaluate((client) => {
      const doc = window.__paneDocs?.[client];
      const state = doc?.toJSON();
      const root = document.querySelector(`[data-testid="doc-${client}"]`);
      const blocks = state
        ? Object.entries(state.blocks)
            .slice(0, 500)
            .map(([id, block]) => {
              const attrs = block.attrs ?? {};
              const safeAttrs: Record<string, unknown> = {};
              for (const key of ["height", "collapsed", "lineNumbers", "wrap"]) {
                if (typeof attrs[key] === "number" || typeof attrs[key] === "boolean") safeAttrs[key] = attrs[key];
              }
              if (attrs.kind === "html") safeAttrs.kind = "html";
              if (typeof attrs.src === "string") safeAttrs.hasSrc = true;
              const element = root?.querySelector(`[data-slot="docblocks/block"][data-block-id="${CSS.escape(id)}"]`);
              return {
                id,
                type: block.type,
                children: block.children?.slice(0, 500),
                attrs: safeAttrs,
                rendered: Boolean(element),
                height: element?.getBoundingClientRect().height ?? null,
                ...(block.type === "embed" ? { iframe: Boolean(element?.querySelector("iframe")) } : {}),
              };
            })
        : null;
      const wire = Array.from(document.querySelectorAll(`[data-testid="wire-${client}"] ul li`))
        .slice(-500)
        .flatMap((el) => {
          const match = /^\[t\+(\d+)ms\] (in|out) (\d+)B$/.exec(el.textContent ?? "");
          return match ? [{ at: Number(match[1]), direction: match[2], bytes: Number(match[3]) }] : [];
        });
      const statusText = document.querySelector(`[data-testid="status-${client}"]`)?.textContent?.trim();
      const status = statusText === "connected" || statusText === "disconnected" ? statusText : "other";
      return {
        documentId: state?.id ?? null,
        rootOrder: state ? doc?.getChildren(state.id).slice(0, 500) : null,
        blocks,
        wire,
        status,
      };
    }, client);
  } catch {
    return { unavailable: true };
  }
}

export { observePeerSockets, snapshotPeer };
