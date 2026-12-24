import {
  type Column,
  type ColumnUpdatePatch,
  type DatabaseBridge,
  type DatabaseBridgeExtensions,
  DatabaseImportWizard,
  type DatabaseImportWizardProps,
  type DatabaseTableProps,
  type EditorProviderProps,
  type Expr,
  type ImportJob,
  type MutationReceipt,
  type ProjectedColumnCreateInput,
  type ProjectedColumnUpdatePatch,
  type ProjectedDatabaseBridge,
  type Reversible,
  type TableRef,
  newMutationContext,
  validateProtocolDescriptor,
} from "docblocks-react-ui";

function bridgeVariants(
  baseline: Omit<DatabaseBridge, "extensions">,
  imports: NonNullable<DatabaseBridgeExtensions["imports"]>
): DatabaseBridge[] {
  return [baseline, { ...baseline, extensions: {} }, { ...baseline, extensions: { imports } }];
}

function importWizardProps(bridge: DatabaseBridge, canImport: boolean, onSelect: (table: TableRef) => Promise<void>) {
  const props = { bridge, canImport, onSelect } satisfies DatabaseImportWizardProps;
  return props satisfies Parameters<typeof DatabaseImportWizard>[0];
}

async function importTable(bridge: DatabaseBridge, file: File) {
  const imports = bridge.extensions?.imports;
  if (!imports) return;

  const staged = await imports.stageImport(file, newMutationContext().operationId);
  const preview = await imports.previewImport(staged.sourceId, staged.defaults);
  const jobId = newMutationContext().operationId;
  const job: ImportJob = await imports.startImport(
    { jobId, previewId: preview.previewId, name: "Sales" },
    newMutationContext()
  );
  return job.state === "succeeded" ? job.tableRef : undefined;
}

async function convertColumn(bridge: DatabaseBridge, tableId: string, columnId: string) {
  const conversions = bridge.extensions?.conversions;
  if (!conversions) return;

  const { previewId, invalidCount } = await conversions.previewConversion(tableId, columnId, {
    target: { type: "numeric" },
  });
  if (invalidCount > 0) return;
  return conversions.applyConversion(tableId, columnId, { previewId }, newMutationContext());
}

async function saveFormula(bridge: DatabaseBridge, tableId: string) {
  const formulas = bridge.extensions?.formulas;
  if (!formulas) return;

  const { version: registryVersion } = await formulas.getFormulaRegistry();
  const expr: Expr = {
    kind: "call",
    fn: "mul",
    args: [
      { kind: "field", columnId: "subtotal" },
      { kind: "literal", type: "numeric", value: "1.2" },
    ],
  };
  const { resultType } = await formulas.previewFormula(tableId, { registryVersion, expr });
  if (resultType === null) return;

  const { schemaRevision } = await bridge.describeTable(tableId);
  const receipt: MutationReceipt<Reversible> = await formulas.saveFormula(
    tableId,
    { registryVersion, expr, name: "Total", expectedSchemaRevision: schemaRevision },
    newMutationContext()
  );
  return receipt;
}

async function renameColumn(bridge: DatabaseBridge, tableId: string, column: Column, name: string) {
  const patch: ColumnUpdatePatch = { ...column, name };
  const receipt = await bridge.updateColumn(tableId, column.id, patch, {
    ...newMutationContext(),
    expectedRevision: column.revision,
  });
  const expr: Expr | undefined = receipt.result.formula?.expr;
  return expr;
}

async function writeClassicCells(bridge: DatabaseBridge, tableId: string, rowId: string, date: Date, amount: number) {
  validateProtocolDescriptor(await bridge.describeProtocol());
  return bridge.batchRows(tableId, { ops: [{ op: "update", rowId, cells: { date, amount } }] }, newMutationContext());
}

async function writeProjectedColumns(bridge: DatabaseBridge, tableId: string, columnId: string) {
  const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const projected = (await bridge.openProjection!(offer)) satisfies ProjectedDatabaseBridge;
  const grants = { read: true, editData: true, saveCommonView: false, managePersonalViews: false };
  const standalone = { bridge: projected, tableId, projection: offer, grants } satisfies DatabaseTableProps;
  const embedded = {
    databaseBridge: projected,
    databaseProjection: offer,
    databaseTableGrants: () => grants,
  } satisfies Pick<EditorProviderProps, "databaseBridge" | "databaseProjection" | "databaseTableGrants">;
  const descriptor = await projected.describeProtocol();
  const profile: { revision: "DBX/1"; scalarProfile: "exact-v1" } = descriptor.projection;
  const capabilities = validateProtocolDescriptor(descriptor, { revision: "DBX/1", scalarProfile: "exact-v1" });

  const patch: ProjectedColumnUpdatePatch = { name: "Amount" };
  const input: ProjectedColumnCreateInput = {
    column: { name: "Price", type: "numeric", position: 0, nullable: true },
  };
  await projected.updateColumn(tableId, columnId, patch, newMutationContext());
  await projected.createColumn(tableId, input, newMutationContext());

  return { profile, capabilities, standalone, embedded };
}

async function createPersonalView(bridge: DatabaseBridge, tableId: string) {
  const views = bridge.extensions?.views;
  if (!views) return;

  const { common } = await views.listViews(tableId);
  const view = await views.createView(tableId, { name: "My sales", config: common.config }, newMutationContext());
  const scope: "personal" = view.scope;
  return { viewId: view.id, scope };
}

async function moveFirstCard(bridge: DatabaseBridge, tableId: string) {
  const board = bridge.extensions?.board;
  if (!board) return;

  const query: Parameters<typeof board.snapshotBoard>[1] = {
    groupColumnId: "status",
    sort: [{ fieldId: "name", direction: "asc" }],
  };
  const { asOfSeq, queryFingerprint } = await board.snapshotBoard(tableId, query);
  const { rows } = await board.readLane(tableId, { query, key: null, asOfSeq, queryFingerprint, cursor: null });
  const [row] = rows;
  if (!row) return;
  return board.moveCard(
    tableId,
    {
      rowId: row.id,
      expectedRowRevision: row.revision,
      query,
      asOfSeq,
      queryFingerprint,
      toLane: "done",
      placement: { mode: "keepOrder" },
    },
    newMutationContext()
  );
}

async function undoEdit(bridge: DatabaseBridge, tableId: string, receipt: MutationReceipt<Reversible>) {
  const history = bridge.extensions?.history;
  if (!history || !receipt.result.reversible) return;

  const { token } = await history.getInverse(tableId, { operationId: receipt.operationId });
  return history.reverse(tableId, { token }, newMutationContext());
}

type ExpectNever<T extends never> = T;
type Settable<Input, Key extends PropertyKey> = Input extends unknown
  ? Key extends keyof Input
    ? Exclude<Input[Key], undefined>
    : never
  : never;
type Extension<Key extends keyof DatabaseBridgeExtensions> = NonNullable<DatabaseBridgeExtensions[Key]>;
type PublicReceipts =
  | Awaited<ReturnType<Extension<"conversions">["applyConversion"]>>
  | Awaited<ReturnType<Extension<"formulas">["saveFormula"]>>
  | Awaited<ReturnType<Extension<"board">["moveCard"]>>
  | Awaited<ReturnType<Extension<"history">["reverse"]>>;
type ExtraKeys<Result, Allowed extends PropertyKey> = Result extends unknown ? Exclude<keyof Result, Allowed> : never;
type BaseDescriptor = Awaited<ReturnType<DatabaseBridge["describeProtocol"]>>;

type DatabaseWriteBoundaries = [
  ExpectNever<Record<never, never> extends Pick<BaseDescriptor, "projection"> ? never : "required base projection">,
  ExpectNever<Exclude<DatabaseImportWizardProps["canImport"], boolean>>,
  ExpectNever<Exclude<Column, ColumnUpdatePatch>>,
  ExpectNever<Exclude<Column, Parameters<DatabaseBridge["createColumn"]>[1]["column"]>>,
  ExpectNever<Settable<Parameters<DatabaseBridge["createColumn"]>[1]["column"], "formula">>,
  ExpectNever<Settable<Parameters<DatabaseBridge["updateColumn"]>[2], "formula">>,
  ExpectNever<Settable<ColumnUpdatePatch, "formula">>,
  ExpectNever<Extract<Expr, { kind: "literal"; type: "numeric" }>["value"] & number>,
  ExpectNever<Settable<Exclude<ImportJob, { state: "succeeded" }>, "tableRef">>,
  ExpectNever<Exclude<keyof Reversible, "reversible">>,
  ExpectNever<Exclude<Reversible["reversible"], true>>,
  ExpectNever<ExtraKeys<PublicReceipts, keyof MutationReceipt<Reversible>>>,
  ExpectNever<ExtraKeys<PublicReceipts["result"], "reversible">>,
  ExpectNever<
    keyof Awaited<ReturnType<Extension<"views">["createView"]>> & (keyof MutationReceipt<unknown> | "receipt")
  >,
];

export {
  bridgeVariants,
  convertColumn,
  createPersonalView,
  importTable,
  importWizardProps,
  moveFirstCard,
  renameColumn,
  saveFormula,
  undoEdit,
  writeClassicCells,
  writeProjectedColumns,
};
export type { DatabaseWriteBoundaries };
