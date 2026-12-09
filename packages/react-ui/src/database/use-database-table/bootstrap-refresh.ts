import type { TableSnapshot } from "../bridge";

/** Queues mutation refreshes until the current bootstrap has subscribed. */
function createBootstrapRefresh() {
  let bootstrapping = false;
  let refreshPending = false;
  let callbacks: Array<(snapshot: TableSnapshot) => void> = [];
  return {
    start: () => {
      bootstrapping = true;
    },
    stop: () => {
      bootstrapping = false;
    },
    clear: () => {
      refreshPending = false;
      callbacks = [];
    },
    defer: (onApplied?: (snapshot: TableSnapshot) => void): boolean => {
      if (!bootstrapping) return false;
      refreshPending = true;
      if (onApplied) callbacks.push(onApplied);
      return true;
    },
    apply: (snapshot: TableSnapshot) => {
      const pending = callbacks;
      callbacks = [];
      pending.forEach((callback) => callback(snapshot));
    },
    takePending: (): boolean => {
      const pending = refreshPending;
      refreshPending = false;
      return pending;
    },
  };
}

export { createBootstrapRefresh };
