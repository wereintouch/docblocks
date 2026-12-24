import type { MemoryBridgeCore } from "../core";
import { buildViewStore } from "./store";

const stores = new WeakMap<MemoryBridgeCore["tables"], ReturnType<typeof buildViewStore>>();

function getViewStore(core: MemoryBridgeCore): ReturnType<typeof buildViewStore> {
  let store = stores.get(core.tables);
  if (store === undefined) {
    store = buildViewStore(core);
    stores.set(core.tables, store);
  }
  return store;
}

export { getViewStore };
