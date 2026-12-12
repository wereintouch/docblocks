import { BridgeError, DBX_REVISION } from "docblocks-react-ui";
import type { DatabaseBridge } from "docblocks-react-ui";

import type { MemoryDatabaseBridge } from "./memory-bridge";

/** A session-local formula fixture. Its seed and grid both supply exact strings;
 * it does not convert or expose the persistent classic playground data. */
function withFormulaProjection(memory: MemoryDatabaseBridge): MemoryDatabaseBridge {
  const openProjection: NonNullable<DatabaseBridge["openProjection"]> = async function (
    this: DatabaseBridge,
    projection
  ) {
    if (projection.revision !== DBX_REVISION || projection.scalarProfile !== "exact-v1") {
      throw new BridgeError("protocol_mismatch", "Unsupported formula demo projection.");
    }
    return {
      ...memory,
      describeProtocol: async () => ({ ...(await this.describeProtocol()), projection }),
      subscribeTable: (id, input, observer) =>
        this.subscribeTable(id, input, {
          ...observer,
          ready: ({ protocol, ...info }) => observer.ready({ ...info, protocol: { ...protocol, projection } }),
        }),
    };
  };
  return { ...memory, openProjection };
}

export { withFormulaProjection };
