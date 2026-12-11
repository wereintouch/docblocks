import type { BoardExtension } from "./board";
import type { ConversionsExtension } from "./conversions";
import type { FormulasExtension } from "./formulas";
import type { HistoryExtension } from "./history";
import type { ImportJobsExtension } from "./imports";
import type { ViewsExtension } from "./views";

interface DatabaseBridgeExtensions {
  imports?: ImportJobsExtension;
  conversions?: ConversionsExtension;
  formulas?: FormulasExtension;
  views?: ViewsExtension;
  board?: BoardExtension;
  history?: HistoryExtension;
}

const DBX_REVISION = "DBX/1";
const DBX_DESCRIPTOR = {
  imports: {
    capability: "importJobsV1",
    methods: [
      "stageImport",
      "previewImport",
      "startImport",
      "getImport",
      "listImports",
      "cancelImport",
      "readImportIssues",
    ],
  },
  conversions: {
    capability: "columnConversionV1",
    methods: ["getConversionOptions", "previewConversion", "applyConversion"],
  },
  formulas: { capability: "formulaV1", methods: ["getFormulaRegistry", "previewFormula", "saveFormula"] },
  views: {
    capability: "namedViewsV1",
    methods: ["listViews", "createView", "saveView", "deleteView", "setLastView", "subscribePersonal"],
  },
  board: { capability: "kanbanV1", methods: ["snapshotBoard", "readLane", "moveCard"] },
  history: { capability: "reversibleEditsV1", methods: ["getInverse", "reverse"] },
} as const satisfies {
  [K in keyof Required<DatabaseBridgeExtensions>]: {
    capability: string;
    methods: readonly (keyof NonNullable<DatabaseBridgeExtensions[K]>)[];
  };
};

type DatabaseExtensionCapability = (typeof DBX_DESCRIPTOR)[keyof DatabaseBridgeExtensions]["capability"];

/** Checks protocol availability, not permissions or cross-section dependencies. */
function getDatabaseExtension<K extends keyof DatabaseBridgeExtensions>(
  extensions: DatabaseBridgeExtensions | undefined,
  capabilities: ReadonlySet<string>,
  key: K
): DatabaseBridgeExtensions[K] | undefined {
  const section = extensions?.[key];
  const { capability, methods } = DBX_DESCRIPTOR[key];
  if (!section || typeof section !== "object" || !capabilities.has(capability)) return undefined;
  return methods.every((method) => typeof Reflect.get(section, method) === "function") ? section : undefined;
}

export { DBX_DESCRIPTOR, DBX_REVISION, getDatabaseExtension };
export type { DatabaseBridgeExtensions, DatabaseExtensionCapability };
