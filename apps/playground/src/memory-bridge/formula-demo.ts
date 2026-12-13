import { BridgeError, DBX_REVISION } from "docblocks-react-ui";
import type { DatabaseBridge, ProtocolDescriptor } from "docblocks-react-ui";

import { type MemoryDatabaseBridge, extensionsForDemo } from "./memory-bridge";
import { createSharedTableFeed } from "./shared-table-feed";

/** A session-local formula fixture. Its seed and grid both supply exact strings;
 * it does not convert or expose the persistent classic playground data. */
function withFormulaProjection(memory: MemoryDatabaseBridge, namedViews = false): MemoryDatabaseBridge {
  const demo = extensionsForDemo(memory);
  const shared = namedViews && demo ? createSharedTableFeed(memory, demo.replayTable) : undefined;
  const openProjection: NonNullable<DatabaseBridge["openProjection"]> = async function (
    this: DatabaseBridge,
    projection
  ) {
    if (projection.revision !== DBX_REVISION || projection.scalarProfile !== "exact-v1") {
      throw new BridgeError("protocol_mismatch", "Unsupported formula demo projection.");
    }
    const conversions = demo?.conversions;
    const views = namedViews ? demo?.views : undefined;
    const board = namedViews ? demo?.board : undefined;
    const project = (protocol: ProtocolDescriptor) => ({
      ...protocol,
      projection,
      capabilities: [
        ...protocol.capabilities,
        ...(conversions ? ["columnConversionV1" as const] : []),
        ...(views ? ["namedViewsV1" as const] : []),
        ...(board ? ["kanbanV1" as const] : []),
      ],
    });
    return {
      ...memory,
      extensions: { ...memory.extensions, conversions, views, board },
      describeProtocol: async () => project(await this.describeProtocol()),
      subscribeTable: (id, input, observer) =>
        (shared ?? this.subscribeTable.bind(this))(id, input, {
          ...observer,
          ready: ({ protocol, ...info }) => observer.ready({ ...info, protocol: project(protocol) }),
        }),
    };
  };
  return { ...memory, openProjection };
}

function withViewerProjection(memory: MemoryDatabaseBridge): DatabaseBridge {
  const demo = extensionsForDemo(memory);
  const views = demo?.viewerViews;
  const subscribe = demo ? createSharedTableFeed(memory, demo.replayTable) : memory.subscribeTable;
  const denied = async (): Promise<never> => {
    throw new BridgeError("forbidden", "Permission denied.");
  };
  const bridge: DatabaseBridge = {
    describeProtocol: memory.describeProtocol,
    listTables: memory.listTables,
    describeTable: memory.describeTable,
    snapshotTable: memory.snapshotTable,
    queryNextPage: memory.queryNextPage,
    resolveRowDisplay: memory.resolveRowDisplay,
    subscribeTable: memory.subscribeTable,
    getOperationStatus: memory.getOperationStatus,
    createTable: denied,
    renameTable: denied,
    createColumn: denied,
    updateColumn: denied,
    deleteColumn: denied,
    restoreDeletedColumn: denied,
    batchRows: denied,
    undeleteRows: denied,
    extensions: { views },
    openProjection: async (projection) => {
      if (projection.revision !== DBX_REVISION || projection.scalarProfile !== "exact-v1") {
        throw new BridgeError("protocol_mismatch", "Unsupported formula demo projection.");
      }
      const project = (protocol: ProtocolDescriptor) => ({
        ...protocol,
        projection,
        capabilities: [
          ...protocol.capabilities.filter(
            (capability) => capability !== "formulaV1" && capability !== "reversibleEditsV1"
          ),
          "namedViewsV1" as const,
          "kanbanV1" as const,
        ],
      });
      const projectedBridge = { ...bridge };
      delete projectedBridge.openProjection;
      return {
        ...projectedBridge,
        extensions: { views, board: extensionsForDemo(memory)?.viewerBoard },
        describeProtocol: async () => project(await memory.describeProtocol()),
        subscribeTable: (id, input, observer) =>
          subscribe(id, input, {
            ...observer,
            ready: ({ protocol, ...info }) => observer.ready({ ...info, protocol: project(protocol) }),
          }),
      };
    },
  };
  return bridge;
}

export { withFormulaProjection, withViewerProjection };
