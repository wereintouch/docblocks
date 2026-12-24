import type { FormulaDefinition, MutationContext, ProjectedDatabaseBridge } from "docblocks-react-ui";

declare const bridge: ProjectedDatabaseBridge;
declare const ctx: MutationContext;
declare const formula: FormulaDefinition;
const column = { name: "Total", type: "numeric", position: 0, nullable: true, formula };
const patch = { name: "Total", formula };

await bridge.createColumn("t", { column }, ctx);
await bridge.updateColumn("t", "c", patch, ctx);
