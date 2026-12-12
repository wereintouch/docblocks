import type { DatabaseBridge, DatabaseProjection } from "../bridge";

const BRIDGE_IDS = new WeakMap<DatabaseBridge, number>();
let nextBridgeId = 0;

function gridSessionKey(bridge: DatabaseBridge, tableId: string, projection?: DatabaseProjection): string {
  let id = BRIDGE_IDS.get(bridge);
  if (id === undefined) {
    id = nextBridgeId++;
    BRIDGE_IDS.set(bridge, id);
  }
  return JSON.stringify([id, tableId, projection !== undefined, projection?.revision, projection?.scalarProfile]);
}

export { gridSessionKey };
