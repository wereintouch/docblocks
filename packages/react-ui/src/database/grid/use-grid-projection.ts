import { useEffect, useState } from "react";

import { BridgeError, DBX_REVISION, isBridgeError, isDatabaseBridge } from "../bridge";
import type { DatabaseBridge, DatabaseProjection } from "../bridge";

const OFFER: DatabaseProjection = Object.freeze({ revision: DBX_REVISION, scalarProfile: "exact-v1" });

/** Grid mounts are keyed by the original bridge and table, not by the active view. */
function useGridProjection(bridge: DatabaseBridge, projection?: DatabaseProjection) {
  const supplied = projection !== undefined;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<DatabaseBridge | BridgeError>();
  useEffect(() => {
    if (supplied || !bridge.openProjection) return;
    let live = true;
    const mismatch = new BridgeError("protocol_mismatch", "The bridge did not open the requested database projection.");
    void (async () => {
      try {
        const projected = await bridge.openProjection!(OFFER);
        if (live) setResult(projected !== bridge && isDatabaseBridge(projected) ? projected : mismatch);
      } catch (error) {
        if (live)
          setResult(
            isBridgeError(error) && error.code === "protocol_mismatch"
              ? new BridgeError(error.code, error.message)
              : mismatch
          );
      }
    })();
    return () => {
      live = false;
    };
  }, [bridge, attempt, supplied]);
  const retry = () => {
    setResult(undefined);
    setAttempt((value) => value + 1);
  };
  if (supplied) {
    // Pin the caller's offer, never the descriptor returned by the handle.
    if (projection?.revision !== OFFER.revision || projection.scalarProfile !== OFFER.scalarProfile) {
      return { result: new BridgeError("protocol_mismatch", "Unsupported database projection."), retry };
    }
    return { result: bridge, retry, expected: OFFER };
  }
  return bridge.openProjection ? { result, retry, expected: OFFER } : { result: bridge, retry, expected: undefined };
}

export { useGridProjection };
