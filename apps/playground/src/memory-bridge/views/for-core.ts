import type { MemoryBridgeCore } from "../core";
import { buildViewStore } from "./store";

const stores = new WeakMap<MemoryBridgeCore, ReturnType<typeof buildViewStore>>();

function getViewStore(core: MemoryBridgeCore): ReturnType<typeof buildViewStore> {
  let store = stores.get(core);
  if (store === undefined) {
    store = buildViewStore(core);
    stores.set(core, store);
  }
  return store;
}

export { getViewStore };
