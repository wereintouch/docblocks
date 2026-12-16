import type { ColumnCreateInput } from "../bridge";
import type { ColumnOpsContext, InverseOp } from "./models";
import { createAttemptContext, newMutationContext } from "./utils";

function columnCreationHistory(ctx: ColumnOpsContext, columnId: string, input: ColumnCreateInput): InverseOp {
  const { writes, tableId, reversible } = ctx;
  const attempts = createAttemptContext();
  let liveColumnId = columnId;
  return {
    label: `create column ${columnId}`,
    forward: async () => {
      if (reversible) {
        // Formula inverses can reference this column by its original ID.
        await attempts.run((context) => writes.restoreDeletedColumn(tableId, liveColumnId, context));
      } else {
        const receipt = await attempts.run((context) => writes.createColumn(tableId, input, context));
        liveColumnId = receipt.result.id;
      }
    },
    inverse: async () => {
      await writes.deleteColumn(tableId, liveColumnId, newMutationContext());
    },
  };
}

export { columnCreationHistory };
