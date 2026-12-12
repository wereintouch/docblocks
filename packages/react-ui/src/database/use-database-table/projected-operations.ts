import { BridgeError, DBX_DESCRIPTOR, getDatabaseExtension } from "../bridge";
import type { DatabaseBridge } from "../bridge";
import type { TableReadiness } from "./use-table-scope";

/** Bind user operations to one confirmed stream generation. The stream itself
 * needs the original handle to bootstrap the next generation. */
function projectedOperations(
  source: DatabaseBridge,
  readiness: TableReadiness,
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
