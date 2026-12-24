import { BridgeError, DBX_REVISION } from "docblocks-react-ui";
import type { DatabaseBridge, ProtocolCapability, ProtocolDescriptor } from "docblocks-react-ui";

import type { ImportSession } from "./imports/models";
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
  role: "author" | "reader" | "viewer",
  access?: ImportSession
): NonNullable<DatabaseBridge["openProjection"]> {
  const viewer = role === "viewer";
  const writable = role === "author";
  const demo = extensionsForDemo(memory, !writable, access);
  const transport = demo.bridge;
  // Pending is local to requests actually queued on this session's transport.
  // An existing receipt (including its expired tombstone) takes precedence.
  const pending = new Set<string>();
  const dispatch = demo.beforeFormulaDispatch;
  const formulas = { ...demo.formulas };
  if (!writable) formulas.saveFormula = denied;
  else if (dispatch) {
    formulas.saveFormula = async (id, input, ctx) => {
      if (demo.hasReceipt(ctx.operationId)) return demo.formulas.saveFormula(id, input, ctx);
      if (pending.has(ctx.operationId)) throw new BridgeError("conflict", "The operation is already in progress.");
      const request = structuredClone({ input, ctx });
      pending.add(request.ctx.operationId);
      try {
        await dispatch();
        return await demo.formulas.saveFormula(id, request.input, request.ctx);
      } finally {
        pending.delete(request.ctx.operationId);
      }
    };
  }
  // Wrappers model distinct authorized sessions; only handles opened in
  // the same session share a physical feed.
  const subscribe = namedViews ? createSharedTableFeed(transport, demo.replayTable) : transport.subscribeTable;
  const capabilities: ProtocolCapability[] = viewer
    ? []
    : ["formulaV1", "reversibleEditsV1", "columnConversionV1", "importJobsV1"];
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
      ...(writable ? transport : readOnly(transport)),
      async getOperationStatus(operationId) {
        if (pending.has(operationId) && !demo.hasReceipt(operationId)) return { state: "pending" as const };
        return transport.getOperationStatus(operationId);
      },
      extensions: {
        ...(!viewer && {
          formulas,
          history: writable ? demo.history : { ...demo.history, reverse: denied },
          conversions: writable ? demo.conversions : { ...demo.conversions, applyConversion: denied },
          imports: demo.imports,
        }),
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

function withFormulaProjection(
  memory: MemoryDatabaseBridge,
  namedViews = false,
  access?: ImportSession
): MemoryDatabaseBridge {
  return { ...memory, openProjection: openDemo(memory, namedViews, "author", access) };
}

/** A signed-in reader negotiates the same features as an author. Grants,
 * rather than missing methods, restrict table mutations. */
function withReaderProjection(memory: MemoryDatabaseBridge, access: ImportSession): DatabaseBridge {
  return { ...readOnly(memory), openProjection: openDemo(memory, true, "reader", access) };
}

function withViewerProjection(memory: MemoryDatabaseBridge): DatabaseBridge {
  return { ...readOnly(memory), openProjection: openDemo(memory, true, "viewer") };
}

export { withFormulaProjection, withReaderProjection, withViewerProjection };
