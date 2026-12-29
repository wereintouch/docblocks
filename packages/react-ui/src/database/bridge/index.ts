// The DatabaseBridge contract's cross-unit surface: the contract's types
// (the ordered row wire, the snapshot / page, the mutation context +
// receipt, the committed-event envelope, the protocol descriptor), the
// structured error, the protocol's negotiation helpers, the column
// annotation, the cell-value parse / filter evaluation, and the enum
// option catalog.
export { DBX_DESCRIPTOR, DBX_REVISION, getDatabaseExtension } from "./extensions/descriptor";
export type {
  DatabaseProjection,
  ProjectedColumnCreateInput,
  ProjectedColumnUpdatePatch,
  ProjectedDatabaseBridge,
} from "./extensions/projection";
export type { DatabaseBridgeExtensions, DatabaseExtensionCapability } from "./extensions/descriptor";
export type { DatabaseImportWizardProps, DatabaseTableGrants } from "./extensions/host";
export type {
  BoardCardPlacement,
  BoardExtension,
  BoardLane,
  BoardLaneKey,
  BoardQuery,
  BoardSnapshot,
} from "./extensions/board";
export type {
  ConversionDependency,
  ConversionIssue,
  ConversionOption,
  ConversionOptions,
  ConversionPreview,
  ConversionSample,
  ConversionTarget,
  ConversionsExtension,
} from "./extensions/conversions";
export type {
  Expr,
  FormulaArgumentDescriptor,
  FormulaCellError,
  FormulaColumn,
  FormulaDefinition,
  FormulaDiagnostic,
  FormulaFunctionDescriptor,
  FormulaFunctionId,
  FormulaLiteral,
  FormulaNullBehavior,
  FormulaPreview,
  FormulaRegistry,
  FormulaResultInference,
  FormulaSample,
  FormulaScalarType,
  FormulasExtension,
} from "./extensions/formulas";
export type { HistoryExtension, InverseCredential, Reversible } from "./extensions/history";
export type {
  ImportColumn,
  ImportColumnOverride,
  ImportColumnType,
  ImportEncoding,
  ImportGridRange,
  ImportHeader,
  ImportIssue,
  ImportIssuesPage,
  ImportJob,
  ImportJobError,
  ImportJobsExtension,
  ImportLimits,
  ImportLocation,
  ImportPreview,
  ImportPreviewRange,
  ImportSampleRow,
  ImportSampleValue,
  ImportSettings,
  ImportSheet,
  ImportTotals,
  StagedImport,
  StartImportInput,
} from "./extensions/imports";
export type {
  BoardViewPreferences,
  GridViewPreferences,
  NamedView,
  NamedViewConfig,
  NamedViewList,
  NamedViewScope,
  PersonalViewObserver,
  ViewsExtension,
} from "./extensions/views";
export { summarizeRows, summaryOps } from "./summaries";
export { TEXT_TYPES, VALUELESS_OPERATORS, columnAnnotation } from "./annotation";
export { conditionMatches, parseCellValue } from "./filter";
export { ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN, ENUM_OPTION_PALETTE } from "./enum";
export { BridgeError, BRIDGE_ERROR_CODES, isBridgeError, isBridgeErrorCode, toBridgeError } from "./errors";
export type { BridgeErrorCode } from "./errors";
export { BASELINE_CAPABILITIES, PROTOCOL_VERSION, isDatabaseBridge, validateProtocolDescriptor } from "./protocol";
export type {
  BatchOp,
  BridgeColumn,
  BridgeColumnAnnotation,
  BridgeTableDescription,
  BridgeValueInput,
  CellMap,
  CellValueParse,
  Column,
  ColumnCreateInput,
  ColumnCreateReference,
  ColumnResetKey,
  ColumnUpdatePatch,
  ColumnSystem,
  DatabaseBridge,
  DomainEvent,
  EnumOptionInput,
  FilterConditionInput,
  FilterInput,
  Id,
  IsoInstant,
  MutationContext,
  MutationReceipt,
  OperationStatus,
  PageQuery,
  PageSnapshot,
  ProtocolCapability,
  ProtocolDescriptor,
  ProtocolLimits,
  QueryOperator,
  QuerySemantics,
  Revision,
  RowPage,
  RowWire,
  SortInput,
  SubscriptionHandle,
  SubscriptionObserver,
  SubscriptionStatus,
  TableDescription,
  TableEnvelopeBase,
  TableEvent,
  TableRef,
  TableSnapshot,
} from "./models";
