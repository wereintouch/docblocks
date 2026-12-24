import { BridgeError } from "docblocks-react-ui";
import type { DatabaseBridge, SubscriptionHandle, SubscriptionObserver, TableEvent } from "docblocks-react-ui";

import type { extensionsForDemo } from "./memory-bridge";
import { clone } from "./utils";

type Replay = NonNullable<ReturnType<typeof extensionsForDemo>>["replayTable"];
type Listener = {
  observer: SubscriptionObserver;
  seq: number;
  pending: TableEvent[];
  booting: boolean;
  started: boolean;
  closed: boolean;
  start: () => void;
};
type Feed = {
  listeners: Set<Listener>;
  handle?: SubscriptionHandle;
  closed: boolean;
  live: boolean;
  queue: TableEvent[];
  delivering: boolean;
};

function createSharedTableFeed(
  memory: Pick<DatabaseBridge, "subscribeTable">,
  replay: Replay
): DatabaseBridge["subscribeTable"] {
  const feeds = new Map<string, Feed>();
  return (tableId, input, observer) => {
    const noop = { unsubscribe(): void {} };
    if (!Number.isInteger(input.afterSeq) || input.afterSeq < 0) {
      observer.status("connecting");
      observer.error(new BridgeError("validation", "The subscription afterSeq must be a non-negative integer."));
      observer.status("closed");
      return noop;
    }
    let feed = feeds.get(tableId);
    const first = feed === undefined;
    if (feed === undefined) {
      feed = { listeners: new Set(), closed: false, live: false, queue: [], delivering: false };
      feeds.set(tableId, feed);
    }
    const active = feed;
    const listener: Listener = {
      observer,
      seq: input.afterSeq,
      pending: [],
      booting: true,
      started: first,
      closed: false,
      start: () => {},
    };
    active.listeners.add(listener);
    const remove = () => {
      listener.closed = true;
      active.listeners.delete(listener);
      if (active.listeners.size === 0 && !active.closed) {
        active.closed = true;
        if (feeds.get(tableId) === active) feeds.delete(tableId);
        active.handle?.unsubscribe();
      }
    };
    const close = () => {
      if (listener.closed) return;
      remove();
      observer.status("closed");
    };
    const deliver = (target: Listener, event: TableEvent) => {
      if (target.closed || event.seq <= target.seq) return;
      if (target.booting) target.pending.push(event);
      else {
        target.seq = event.seq;
        target.observer.event(event);
      }
    };
    const flush = (target: Listener) => {
      while (!target.closed && target.pending.length > 0) {
        target.pending.sort((a, b) => a.seq - b.seq);
        const event = target.pending.shift()!;
        if (event.seq <= target.seq) continue;
        target.seq = event.seq;
        target.observer.event(event);
      }
      target.booting = false;
    };
    listener.start = () => {
      if (listener.closed || listener.started) return;
      listener.started = true;
      try {
        startListener();
      } catch (error) {
        remove();
        throw error;
      }
    };
    const startListener = () => {
      const snapshot = replay(tableId, input.afterSeq);
      observer.ready({ afterSeq: input.afterSeq, headSeq: snapshot.headSeq, protocol: snapshot.protocol });
      if (listener.closed) return;
      if (snapshot.expired) {
        observer.status("replaying");
        observer.reset({ code: "replay_expired" });
        close();
        return;
      }
      if (input.afterSeq < snapshot.headSeq) {
        observer.status("replaying");
        for (const event of snapshot.events) {
          if (!listener.closed && event.seq > listener.seq) {
            listener.seq = event.seq;
            observer.event(event);
          }
        }
      }
      flush(listener);
    };
    const terminal = (notify: (target: Listener) => void) => {
      if (active.closed) return;
      active.closed = true;
      if (feeds.get(tableId) === active) feeds.delete(tableId);
      const targets = [...active.listeners];
      active.listeners.clear();
      for (const target of targets) target.closed = true;
      active.handle?.unsubscribe();
      let failure: unknown;
      for (const target of targets) {
        try {
          notify(target);
        } catch (error) {
          failure ??= error;
        }
        try {
          target.observer.status("closed");
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure !== undefined) throw failure;
    };
    if (first) {
      let handle: SubscriptionHandle;
      try {
        handle = memory.subscribeTable(tableId, input, {
          status: (status) => {
            if (status === "closed") {
              terminal(() => {});
              return;
            }
            active.live = status === "live";
            for (const target of [...active.listeners]) {
              if (target.closed) continue;
              if (status === "live") {
                if (!target.started) target.start();
                else flush(target);
              }
              if (!target.closed && target.started) target.observer.status(status);
            }
          },
          ready: (info) => {
            for (const target of [...active.listeners]) {
              if (!target.closed && target.started) target.observer.ready({ ...info, afterSeq: target.seq });
            }
          },
          event: (event) => {
            if (active.closed) return;
            active.queue.push(event);
            if (active.delivering) return;
            active.delivering = true;
            try {
              while (active.queue.length) {
                const next = active.queue.shift()!;
                let failure: unknown;
                for (const target of [...active.listeners]) {
                  try {
                    deliver(target, clone(next));
                  } catch (error) {
                    failure ??= error;
                  }
                }
                if (failure !== undefined) throw failure;
              }
            } finally {
              active.delivering = false;
            }
          },
          error: (error) => terminal((target) => target.observer.error(error)),
          reset: (reason) => terminal((target) => target.observer.reset(reason)),
        });
      } catch (error) {
        active.closed = true;
        for (const target of active.listeners) target.closed = true;
        active.listeners.clear();
        if (feeds.get(tableId) === active) feeds.delete(tableId);
        throw error;
      }
      active.handle = handle;
      if (active.closed) handle.unsubscribe();
    } else {
      try {
        observer.status("connecting");
        if (active.live) {
          listener.start();
          if (!listener.closed) observer.status("live");
        }
      } catch (error) {
        remove();
        throw error;
      }
    }
    return { unsubscribe: close };
  };
}

export { createSharedTableFeed };
