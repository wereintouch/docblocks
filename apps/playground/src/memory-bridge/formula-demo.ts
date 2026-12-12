import { BridgeError, DBX_REVISION } from "docblocks-react-ui";
import type { DatabaseBridge, ProtocolDescriptor } from "docblocks-react-ui";

import { type MemoryDatabaseBridge, conversionsForDemo } from "./memory-bridge";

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
    const conversions = conversionsForDemo(memory);
    const project = (protocol: ProtocolDescriptor) => ({
      ...protocol,
      projection,
      capabilities: conversions ? [...protocol.capabilities, "columnConversionV1" as const] : protocol.capabilities,
    });
    return {
      ...memory,
      extensions: { ...memory.extensions, conversions },
      describeProtocol: async () => project(await this.describeProtocol()),
      subscribeTable: (id, input, observer) =>
        this.subscribeTable(id, input, {
          ...observer,
          ready: ({ protocol, ...info }) => observer.ready({ ...info, protocol: project(protocol) }),
        }),
    };
  };
  return { ...memory, openProjection };
}

export { withFormulaProjection };
