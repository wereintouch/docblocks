import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import type { MemoryDatabaseBridge } from "../src/memory-bridge";

const EXACT = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;

async function exactBridge(memory: MemoryDatabaseBridge = createMemoryDatabaseBridge()) {
  const wrapper = withFormulaProjection(memory);
  return { ...memory, ...(await wrapper.openProjection!(EXACT)) };
}

export { EXACT, exactBridge };
