import { BridgeError, DBX_DESCRIPTOR, getDatabaseExtension } from "../bridge";
import type { DatabaseBridge } from "../bridge";
import type { TableReadiness } from "./use-table-scope";

/** Bind user operations to one confirmed stream generation. The stream itself
 * needs the original handle to bootstrap the next generation. */
function projectedOperations(
  source: DatabaseBridge,
  readiness: Pick<TableReadiness, "confirmed" | "mounted" | "wait" | "settle">,
  current: () => boolean
): DatabaseBridge {
  const check = () => {
    if (!readiness.confirmed || !current())
      throw new BridgeError("protocol_mismatch", "The database projection is not active.");
  };
  async function run<T>(send: () => Promise<T>): Promise<T> {
    check();
    try {
      return await send();
    } finally {
      while (current() && readiness.mounted && !readiness.confirmed) await readiness.wait();
      check();
    }
  }
  // Preserve incomplete sections as unavailable. The grid also checks the negotiated capabilities.
  const formulas = getDatabaseExtension(source.extensions, new Set([DBX_DESCRIPTOR.formulas.capability]), "formulas");
  const history = getDatabaseExtension(source.extensions, new Set([DBX_DESCRIPTOR.history.capability]), "history");
  const conversions = getDatabaseExtension(
    source.extensions,
    new Set([DBX_DESCRIPTOR.conversions.capability]),
    "conversions"
  );
  const views = getDatabaseExtension(source.extensions, new Set([DBX_DESCRIPTOR.views.capability]), "views");
  const board = getDatabaseExtension(source.extensions, new Set([DBX_DESCRIPTOR.board.capability]), "board");
  return {
    describeProtocol: () => run(() => source.describeProtocol()),
    listTables: () => run(() => source.listTables()),
    createTable: (...args) => run(() => source.createTable(...args)),
    renameTable: (...args) => run(() => source.renameTable(...args)),
    describeTable: (...args) => run(() => source.describeTable(...args)),
    snapshotTable: (...args) => run(() => source.snapshotTable(...args)),
    queryNextPage: (...args) => run(() => source.queryNextPage(...args)),
    createColumn: (...args) => run(() => source.createColumn(...args)),
    updateColumn: (...args) => run(() => source.updateColumn(...args)),
    deleteColumn: (...args) => run(() => source.deleteColumn(...args)),
    restoreDeletedColumn: (...args) => run(() => source.restoreDeletedColumn(...args)),
    resolveRowDisplay: (...args) => run(() => source.resolveRowDisplay(...args)),
    batchRows: (...args) => run(() => source.batchRows(...args)),
    undeleteRows: (...args) => run(() => source.undeleteRows(...args)),
    subscribeTable: (...args) => {
      check();
      return source.subscribeTable(...args);
    },
    getOperationStatus: (...args) => run(() => source.getOperationStatus(...args)),
    extensions: {
      board: board && {
        snapshotBoard: (...args) => run(() => board.snapshotBoard(...args)),
        readLane: (...args) => run(() => board.readLane(...args)),
        moveCard: (...args) => run(() => board.moveCard(...args)),
      },
      views: views && {
        listViews: (...args) => run(() => views.listViews(...args)),
        createView: (...args) => run(() => views.createView(...args)),
        saveView: (...args) => run(() => views.saveView(...args)),
        deleteView: (...args) => run(() => views.deleteView(...args)),
        setLastView: (...args) => run(() => views.setLastView(...args)),
        subscribePersonal: async (tableId, observer) => {
          let handle: Awaited<ReturnType<typeof views.subscribePersonal>> | undefined;
          let active = true;
          const unsubscribe = () => {
            if (!active) return;
            active = false;
            handle?.unsubscribe();
          };
          const notify = async (callback: () => void) => {
            while (active && current() && readiness.mounted && !readiness.confirmed) await readiness.wait();
            if (active && current() && readiness.mounted && readiness.confirmed) callback();
          };
          try {
            // A rebaseline can replace the table query in the same commit as the private watch.
            while (current() && readiness.mounted && !readiness.confirmed) await readiness.wait();
            if (!readiness.mounted)
              throw new BridgeError("protocol_mismatch", "The database projection is not active.");
            await run(async () => {
              handle = await views.subscribePersonal(tableId, {
                onInvalidate: () => void notify(observer.onInvalidate),
                onReconnect: () => void notify(observer.onReconnect),
              });
            });
            void (async () => {
              while (active && current() && readiness.mounted) await readiness.wait();
              unsubscribe();
            })();
            return { unsubscribe };
          } catch (error) {
            unsubscribe();
            throw error;
          }
        },
      },
      conversions: conversions && {
        getConversionOptions: (...args) => run(() => conversions.getConversionOptions(...args)),
        previewConversion: (...args) => run(() => conversions.previewConversion(...args)),
        applyConversion: (...args) => run(() => conversions.applyConversion(...args)),
      },
      history: history && {
        getInverse: (...args) => run(() => history.getInverse(...args)),
        reverse: (...args) => run(() => history.reverse(...args)),
      },
      formulas: formulas && {
        getFormulaRegistry: () => run(() => formulas.getFormulaRegistry()),
        previewFormula: (...args) => run(() => formulas.previewFormula(...args)),
        saveFormula: (...args) => run(() => formulas.saveFormula(...args)),
      },
    },
  };
}

export { projectedOperations };
