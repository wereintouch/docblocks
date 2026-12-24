// @vitest-environment jsdom
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { pressHitAt } from "../src/canvas/canvas-view/hit-stack";
import { renderCanvas } from "./canvas-connector-label.helpers";
import { pressAt } from "./canvas-press";

afterEach(cleanup);

function scene(kind: "group" | "shape", text = "") {
  const doc = createDoc({ id: "overlap", createdAt: "2026-01-01T00:00:00.000Z" });
  let connector = "";
  let background = "";
  const y = kind === "group" ? -50 : 0;
  doc.transact(() => {
    const surface = doc.insertBlock("surface");
    background =
      kind === "group"
        ? doc.insertBlock("group", { members: [], title: "Container" }, { parent: surface })
        : doc.insertBlock("shape", { variant: "rect", text }, { parent: surface });
    doc.setGeometry(background, { x: 0, y: 0, w: 200, h: 100 });
    connector = doc.insertBlock(
      "connector",
      {
        start: { x: -80, y },
        end: { x: 80, y },
        points: [[0, y]],
      },
      { parent: surface }
    );
  });
  return { doc, connector, background };
}

describe("connector overlap", () => {
  it("opens the topmost connector label over an empty rectangle", () => {
    const { doc, connector, background } = scene("shape");
    const { view } = renderCanvas(doc);
    const shape = view.querySelector<HTMLElement>(
      `[data-block-id="${background}"] [data-slot="docblocks/shape-text-target"]`
    )!;
    const line = view.querySelector<SVGElement>(`[data-connector-hit="${connector}"]`)!;
    const previous = document.elementsFromPoint;
    document.elementsFromPoint = () => [line, shape];
    try {
      fireEvent.doubleClick(line, { clientX: 0, clientY: 0 });
      expect(document.querySelector('[data-slot="docblocks/connector-label-edit"]')).not.toBeNull();
    } finally {
      document.elementsFromPoint = previous;
    }
  });

  it("reaches the label action with Alt-click through a filled rectangle", () => {
    const { doc, connector, background } = scene("shape", "Foreground");
    doc.setZOrder(background, "toFront");
    const { view } = renderCanvas(doc);
    pressAt(view, { x: 0, y: 0 });
    pressAt(view, { x: 0, y: 0 }, { altKey: true });
    expect(view.querySelector(`[data-connector-waypoint-id="${connector}"]`)).not.toBeNull();
    fireEvent.click(view.querySelector('[aria-label="Connector label"]')!);
    expect(view.querySelector('[data-slot="docblocks/connector-label-edit"]')).not.toBeNull();
  });

  it("selects and exposes a bend on a container border", () => {
    const { doc, connector } = scene("group");
    const { view } = renderCanvas(doc);
    expect(pressHitAt(doc, { x: 0, y: -50 }, 1)?.id).toBe(connector);
    pressAt(view, { x: 0, y: -50 });
    const dot = view.querySelector<SVGElement>(`[data-connector-waypoint-id="${connector}"]`);
    expect(dot).not.toBeNull();
    expect(Number(dot!.parentElement!.style.zIndex)).toBeGreaterThan(45);
    const hit = dot!.querySelector("circle")!;
    fireEvent.pointerDown(hit, { button: 0, pointerId: 1, clientX: 0, clientY: -50 });
    fireEvent.pointerMove(view, { pointerId: 1, buttons: 1, clientX: 20, clientY: -30 });
    fireEvent.pointerUp(view, { pointerId: 1, clientX: 20, clientY: -30 });
    const line = doc.getBlock(connector);
    expect(line?.type === "connector" && line.attrs.points).toEqual([[20, -30]]);
  });
});
