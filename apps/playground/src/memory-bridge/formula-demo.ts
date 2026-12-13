import { BridgeError, DBX_REVISION } from "docblocks-react-ui";
import type { DatabaseBridge, ProtocolCapability, ProtocolDescriptor } from "docblocks-react-ui";

import { type MemoryDatabaseBridge, extensionsForDemo } from "./memory-bridge";
import { createSharedTableFeed } from "./shared-table-feed";

async function denied(): Promise<never> {
  throw new BridgeError("forbidden", "Permission denied.", { details: { reason: "permission_denied" } });
}

function readOnly(bridge: DatabaseBridge): DatabaseBridge {
  return {
    describeProtocol: bridge.describeProtocol,
    listTables: bridge.listTables,
    describeTable: bridge.describeTable,
    snapshotTable: bridge.snapshotTable,
    queryNextPage: bridge.queryNextPage,
    resolveRowDisplay: bridge.resolveRowDisplay,
    subscribeTable: bridge.subscribeTable,
    getOperationStatus: bridge.getOperationStatus,
    createTable: denied,
    renameTable: denied,
    createColumn: denied,
    updateColumn: denied,
    deleteColumn: denied,
    restoreDeletedColumn: denied,
    batchRows: denied,
    undeleteRows: denied,
  };
}

function openDemo(
  memory: MemoryDatabaseBridge,
  namedViews: boolean,
  viewer: boolean
): NonNullable<DatabaseBridge["openProjection"]> {
  const demo = extensionsForDemo(memory, viewer);
  const transport = demo.bridge;
  // Wrappers model distinct authorized sessions; only handles opened in
  // the same session share a physical feed.
  const subscribe = namedViews ? createSharedTableFeed(transport, demo.replayTable) : transport.subscribeTable;
  const capabilities: ProtocolCapability[] = viewer ? [] : ["formulaV1", "reversibleEditsV1", "columnConversionV1"];
  if (namedViews) capabilities.push("namedViewsV1", "kanbanV1");
  const project = (protocol: ProtocolDescriptor) => ({
    ...protocol,
    projection: { revision: DBX_REVISION, scalarProfile: "exact-v1" } as const,
    capabilities: [...protocol.capabilities, ...capabilities],
  });
  return async (offer) => {
    if (offer?.revision !== DBX_REVISION || offer.scalarProfile !== "exact-v1")
      throw new BridgeError("protocol_mismatch", "Unsupported formula demo projection.");
    return {
      ...(viewer ? readOnly(transport) : transport),
      extensions: {
        ...(!viewer && { formulas: demo.formulas, history: demo.history, conversions: demo.conversions }),
        ...(namedViews && { views: demo.views, board: demo.board }),
      },
      describeProtocol: async () => project(await transport.describeProtocol()),
      subscribeTable: (id, input, observer) =>
        subscribe(id, input, {
          ...observer,
          ready: ({ protocol, ...info }) => observer.ready({ ...info, protocol: project(protocol) }),
        }),
    };
  };
}

function withFormulaProjection(memory: MemoryDatabaseBridge, namedViews = false): MemoryDatabaseBridge {
  return { ...memory, openProjection: openDemo(memory, namedViews, false) };
}

function withViewerProjection(memory: MemoryDatabaseBridge): DatabaseBridge {
  return { ...readOnly(memory), openProjection: openDemo(memory, true, true) };
}

export { withFormulaProjection, withViewerProjection };
