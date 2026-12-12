// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

it("does not offer formula writes on a classic connection even with a complete section and capability", async () => {
  const base = createMemoryDatabaseBridge();
  const { tableId } = await seed(base);
  render(<DatabaseTable bridge={base} tableId={tableId} />);
  await waitFor(() => expect(document.body.textContent).toContain("Alice"));
  expect(document.querySelector('[data-slot="docblocks/database-formula"]')).toBeNull();
});

it("rejects a classic snapshot containing a computed column before publishing any rows", async () => {
  const base = createMemoryDatabaseBridge();
  const { tableId } = await seed(base);
  const { schemaRevision } = await base.describeTable(tableId);
  await base.extensions!.formulas!.saveFormula(
    tableId,
    {
      name: "computed",
      expr: { kind: "literal", type: "integer", value: "1" },
      registryVersion: "registry-1",
      expectedSchemaRevision: schemaRevision,
    },
    ctx()
  );
  render(<DatabaseTable bridge={base} tableId={tableId} />);
  await waitFor(() => expect(document.querySelector('[data-slot="docblocks/database-broken"]')).not.toBeNull());
  expect(document.body.textContent).not.toContain("Alice");
});

it.each([
  [true, "invalid_filter"],
  [false, "invalid_filter"],
  [false, "invalid_operator"],
] as const)(
  "requires an explicit editable action to discard an incompatible saved filter (readOnly: %s, error: %s)",
  async (readOnly, code) => {
    const base = createMemoryDatabaseBridge();
    const { tableId, nameColumnId } = await seed(base);
    const filter = { logic: "and" as const, conditions: [{ columnId: nameColumnId, op: ">=", value: 18.5 }] };
    const changed = vi.fn();
    const attempts = vi.fn();
    const bridge: DatabaseBridge = {
      ...base,
      openProjection: async (projection) => ({
        ...base,
        describeProtocol: async () => ({ ...(await base.describeProtocol()), projection }),
        describeTable: async (id) => {
          const schema = await base.describeTable(id);
          schema.columns[0]!.type = "integer";
          return schema;
        },
        snapshotTable: async (id, query) => {
          attempts();
          if (query.filter?.conditions.length) throw new BridgeError(code, "Unsupported operand");
          return base.snapshotTable(id, query);
        },
        subscribeTable: (id, input, observer) =>
          base.subscribeTable(id, input, {
            ...observer,
            ready: (info) => observer.ready({ ...info, protocol: { ...info.protocol, projection } }),
          }),
      }),
    };
    render(
      <DatabaseTable
        bridge={bridge}
        tableId={tableId}
        view={{ filter, sort: [] }}
        onViewChange={changed}
        readOnly={readOnly}
      />
    );
    await waitFor(() => expect(document.body.textContent).toContain("Unsupported operand"));
    expect(attempts).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
    const clear = document.querySelector('[data-slot="docblocks/database-clear-filter"]');
    if (readOnly) {
      expect(clear).toBeNull();
      return;
    }
    expect(clear).not.toBeNull();
    fireEvent.click(clear!);
    await waitFor(() => expect(document.body.textContent).toContain("Alice"));
    expect(changed).toHaveBeenCalledExactlyOnceWith({ filter: { logic: "and", conditions: [] } });
  }
);
