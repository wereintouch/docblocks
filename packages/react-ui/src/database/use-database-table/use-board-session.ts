import { useRef, useState } from "react";

import { BridgeError, getDatabaseExtension } from "../bridge";
import type { DatabaseBridge, ProtocolCapability } from "../bridge";

function useBoardSession(
  bridge: DatabaseBridge,
  identity: object,
  projected: boolean,
  capabilities: readonly ProtocolCapability[],
  controls: { current: { die: (error: unknown) => void } | null }
) {
  const [boardVersion, setBoardVersion] = useState(0);
  const head = useRef<{ identity: object; seq: number } | null>(null);
  if (head.current && head.current.identity !== identity) head.current = null;
  const noteBoardHead = (seq: number, force = false) => {
    if (force || head.current === null || seq > head.current.seq) {
      head.current = { identity, seq: Math.max(seq, head.current?.seq ?? seq) };
      setBoardVersion((version) => version + 1);
    }
  };
  const board = projected ? getDatabaseExtension(bridge.extensions, new Set(capabilities), "board") : undefined;
  const bumpBoardVersion = () => setBoardVersion((version) => version + 1);
  const revokeBoard = () => controls.current?.die(new BridgeError("forbidden", "Table access was revoked."));
  // A receipt can precede its feed. Do not advance the subscription's observed head from a reply.
  const observed = head.current;
  const confirmMove = () => {
    if (head.current === observed) bumpBoardVersion();
  };
  return { board, boardVersion, bumpBoardVersion, noteBoardHead, revokeBoard, confirmMove };
}

export { useBoardSession };
