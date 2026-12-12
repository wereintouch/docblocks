import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { InvalidAttrsError, InvalidOperationError, attach, createDoc, loadDoc } from "../src";
import type { ConnectorAttrs, DatabaseFilterPayload, Doc, Geometry } from "../src";
import { FakeProvider } from "./sync-attach.helpers";

type Patch = Parameters<Doc["applyMaintenancePatches"]>[0][number];

const FILTER: DatabaseFilterPayload = {
  logic: "and",
  conditions: [],
  groups: [{ logic: "or", conditions: [{ columnId: "cost", op: "eq", value: "1.25" }] }],
};

function scene() {
  const seed = createDoc({ title: "Initial" });
  const linked = seed.insertBlock("database", {
    tableId: "costs",
    name: "Costs",
    filter: { logic: "or", conditions: [] },
  });
  const inline = seed.insertBlock("database", { columns: [] });
  const surface = seed.insertBlock("surface");
  const connector = seed.insertBlock("connector", { start: { x: 0, y: 0 }, end: { x: 14, y: 0 } }, { parent: surface });
  return { doc: loadDoc(seed.encode()), linked, inline, connector };
}

function filterOf(doc: Doc, id: string): DatabaseFilterPayload | undefined {
  const block = doc.getBlock(id);
  return block?.type === "database" ? block.attrs.filter : undefined;
}

describe("linked table maintenance", () => {
  it("accepts filter repairs without narrowing the existing canvas patch type", () => {
    type CanvasPatch = {
      id: string;
      geometry?: Partial<Geometry>;
      attrs?: Partial<Pick<ConnectorAttrs, "start" | "end" | "points" | "sectors">>;
    };
    type FilterPatch = { id: string; attrs: { filter: DatabaseFilterPayload } };
    type FilterWithGeometry = FilterPatch & { geometry: Partial<Geometry> };
    type FilterWithRoute = { id: string; attrs: FilterPatch["attrs"] & { end: ConnectorAttrs["end"] } };
    expectTypeOf<CanvasPatch extends Patch ? true : false>().toEqualTypeOf<true>();
    expectTypeOf<FilterPatch extends Patch ? true : false>().toEqualTypeOf<true>();
    expectTypeOf<FilterWithGeometry extends Patch ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<FilterWithRoute extends Patch ? true : false>().toEqualTypeOf<false>();
  });

  it("syncs a mixed repair batch in one update without adding history or clearing redo", () => {
    const { doc, linked, connector } = scene();
    doc.setTitle("First edit");
    doc.setTitle("Second edit");
    doc.undo();
    const peer = loadDoc(doc.encode());
    const wire = new FakeProvider();
    const peerWire = new FakeProvider();
    attach(doc, wire);
    attach(peer, peerWire);
    const count = wire.sent.length;
    const peerCount = peerWire.sent.length;

    doc.applyMaintenancePatches([
      { id: linked, attrs: { filter: FILTER } },
      { id: connector, attrs: { end: { x: 10, y: 0 } } },
    ]);
    expect(doc.getBlock(linked)).toMatchObject({ attrs: { tableId: "costs", name: "Costs", filter: FILTER } });
    expect(doc.getBlock(connector)).toMatchObject({ attrs: { end: { x: 10, y: 0 } } });
    expect(wire.sent).toHaveLength(count + 1);
    for (const update of wire.sent.slice(count)) peerWire.deliver(update);
    expect(peer.toJSON()).toEqual(doc.toJSON());
    expect(peerWire.sent).toHaveLength(peerCount);
    expect(peer.canUndo).toBe(false);

    expect(doc.canRedo).toBe(true);
    doc.undo();
    expect(doc.meta.title).toBe("Initial");
    expect(doc.canUndo).toBe(false);
    expect(filterOf(doc, linked)).toEqual(FILTER);
    doc.redo();
    expect(doc.meta.title).toBe("First edit");
    doc.redo();
    expect(doc.meta.title).toBe("Second edit");
    expect(filterOf(doc, linked)).toEqual(FILTER);
    expect(doc.canRedo).toBe(false);
  });

  it("makes no write for an empty batch or a structurally unchanged filter", () => {
    const { doc, linked } = scene();
    const wire = new FakeProvider();
    attach(doc, wire);
    doc.applyMaintenancePatches([{ id: linked, attrs: { filter: FILTER } }]);
    const before = doc.encode();
    const count = wire.sent.length;
    const equalFilter: DatabaseFilterPayload = {
      groups: [{ conditions: [{ value: "1.25", op: "eq", columnId: "cost" }], logic: "or" }],
      conditions: [],
      logic: "and",
    };
    doc.applyMaintenancePatches([]);
    doc.applyMaintenancePatches([{ id: linked, attrs: { filter: equalFilter } }]);
    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(count);
    expect(doc.canUndo).toBe(false);
    expect(doc.canRedo).toBe(false);
  });

  it.each([
    ["inline database", "inline", { attrs: { filter: FILTER } }, InvalidAttrsError],
    ["connector", "connector", { attrs: { filter: FILTER } }, InvalidAttrsError],
    ["unknown attribute", "linked", { attrs: { filter: FILTER, name: "Renamed" } }, InvalidAttrsError],
    ["missing filter", "linked", { attrs: {} }, InvalidAttrsError],
    ["undefined filter", "linked", { attrs: { filter: undefined } }, InvalidAttrsError],
    ["geometry with filter", "linked", { geometry: { x: 7 }, attrs: { filter: FILTER } }, InvalidOperationError],
    ["geometry alone", "linked", { geometry: { x: 7, y: 0, w: 80, h: 40 } }, InvalidOperationError],
  ] as const)("rejects %s without writing", (_name, target, patch, error) => {
    const state = scene();
    const { doc } = state;
    const before = doc.encode();
    expect(() => doc.applyMaintenancePatches([{ id: state[target], ...patch } as unknown as Patch])).toThrow(error);
    expect(doc.encode()).toEqual(before);
    expect(doc.canUndo).toBe(false);
  });

  it("validates a malformed filter before writing any patch in the batch", () => {
    const { doc, linked, connector } = scene();
    const wire = new FakeProvider();
    attach(doc, wire);
    const count = wire.sent.length;
    const before = doc.encode();
    const filter = {
      logic: "and",
      conditions: [],
      groups: [{ logic: "xor", conditions: [] }],
    } as unknown as DatabaseFilterPayload;
    const repair = () =>
      doc.applyMaintenancePatches([
        { id: connector, attrs: { end: { x: 10, y: 0 } } },
        { id: linked, attrs: { filter } },
      ]);
    expect(repair).toThrow(InvalidAttrsError);
    expect(repair).toThrow('The filter logic must be "and" or "or"');
    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(count);
    expect(doc.canUndo).toBe(false);
  });

  const cycle: unknown[] = [];
  cycle.push(cycle);
  const deeplyNested = Array.from({ length: 10_000 }).reduce<unknown>((inner) => [inner], null);

  const invalidValues = [
    ["a function", () => true],
    ["NaN", NaN],
    ["infinity", { nested: [Infinity] }],
    ["undefined", undefined],
    ["a nested undefined", { nested: undefined }],
    ["a sparse array", Array<unknown>(1)],
    ["an array with an extra field", Object.assign([1], { extra: true })],
    ["a bigint", 1n],
    ["a symbol", Symbol("value")],
    ["a symbol key", { [Symbol("key")]: true }],
    ["a non-enumerable field", Object.defineProperty({}, "hidden", { value: true })],
    ["an instance object", new Date(0)],
    ["an array subclass", new (class extends Array<number> {})(1, 2)],
    ["a cycle", cycle],
    ["excessive nesting", deeplyNested],
    ["a non-round-trippable prototype key", { ["__proto__"]: { name: "data" } }],
  ] as const;

  it.each([
    ...invalidValues.map(([name, value]) => [name, { columnId: "cost", op: "eq", value }] as const),
    ["an own constructor on a condition", { columnId: "cost", op: "eq", value: true, constructor: "data" }],
  ] as const)("rejects %s in a filter before writing any patch in the batch", (_name, condition) => {
    const { doc, linked, connector } = scene();
    const wire = new FakeProvider();
    attach(doc, wire);
    const count = wire.sent.length;
    const before = doc.encode();
    const filter: DatabaseFilterPayload = { logic: "and", conditions: [condition] };
    expect
      .soft(() =>
        doc.applyMaintenancePatches([
          { id: connector, attrs: { end: { x: 10, y: 0 } } },
          { id: linked, attrs: { filter } },
        ])
      )
      .toThrow(InvalidAttrsError);
    expect(doc.getBlock(connector)).toMatchObject({ attrs: { end: { x: 14, y: 0 } } });
    expect(doc.encode()).toEqual(before);
    expect(wire.sent).toHaveLength(count);
    expect(doc.canUndo).toBe(false);
  });

  it("rejects accessor properties without evaluating them", () => {
    const { doc, linked } = scene();
    const before = doc.encode();
    const getter = vi.fn(() => FILTER);
    const filter: DatabaseFilterPayload = { logic: "and", conditions: [{ columnId: "cost", op: "eq" }] };
    Object.defineProperty(filter.conditions[0], "value", { enumerable: true, get: getter });
    const accessorAttrs = Object.defineProperty({}, "filter", { enumerable: true, get: getter }) as {
      filter: DatabaseFilterPayload;
    };

    expect.soft(() => doc.applyMaintenancePatches([{ id: linked, attrs: { filter } }])).toThrow(InvalidAttrsError);
    expect.soft(() => doc.applyMaintenancePatches([{ id: linked, attrs: accessorAttrs }])).toThrow(InvalidAttrsError);
    expect(getter).not.toHaveBeenCalled();
    expect(doc.encode()).toEqual(before);
  });

  it("does not reread caller-owned filter data after preparing a later patch", () => {
    const { doc, linked, connector } = scene();
    const initialValue: unknown = { enabled: true };
    const condition = { columnId: "cost", op: "eq", value: initialValue };
    const filter: DatabaseFilterPayload = { logic: "and", conditions: [condition] };
    doc.applyMaintenancePatches([
      { id: linked, attrs: { filter } },
      {
        id: connector,
        attrs: {
          get end() {
            condition.value = () => true;
            return { x: 10, y: 0 };
          },
        },
      },
    ]);
    expect(filterOf(doc, linked)?.conditions[0]?.value).toEqual({ enabled: true });
    expect(doc.getBlock(connector)).toMatchObject({ attrs: { end: { x: 10, y: 0 } } });
  });

  it("writes nested JSON data, allowing omitted values and repeated object references", () => {
    const { doc, linked } = scene();
    const nested = [null, true, 1.25, "text"];
    const value = { nested: [...nested] };
    const filter: DatabaseFilterPayload = {
      logic: "and",
      conditions: [
        { columnId: "cost", op: "empty" },
        { columnId: "cost", op: "eq", value: [value, value] },
      ],
      groups: null,
    };
    doc.applyMaintenancePatches([{ id: linked, attrs: { filter } }]);
    expect(filterOf(loadDoc(doc.encode()), linked)).toEqual(filter);
    value.nested.push("changed");
    expect(filterOf(doc, linked)?.conditions[1]?.value).toEqual([{ nested }, { nested }]);
  });
});
