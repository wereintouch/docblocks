// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { pressHitAt } from "../src/canvas/canvas-view/hit-stack";
import { renderCanvas } from "./canvas-connector-label.helpers";
import { pressAt } from "./canvas-press";

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const textLinks = [{ from: 0, to: 4, href: "https://example.com", text: "Open" }];

it("renders links only over matching fragments in shapes, connector labels and small titles", () => {
  const doc = createDoc({ id: "labels" });
  const parent = doc.insertBlock("surface");
  const group = doc.insertBlock(
    "group",
    { members: [], title: "Open title", fontSize: 24, bold: true, textLinks },
    { parent }
  );
  doc.setGeometry(group, { x: 0, y: 0, w: 40, h: 40 });
  doc.insertBlock("shape", { variant: "rect", text: "Open shape", bold: true, textLinks }, { parent });
  doc.insertBlock("shape", { variant: "rect", text: "Changed", textLinks }, { parent });
  doc.insertBlock(
    "connector",
    { start: { x: -80, y: 0 }, end: { x: 80, y: 0 }, label: "Open label", textLinks },
    { parent }
  );
  const { view } = renderCanvas(doc);
  const title = view.querySelector<HTMLElement>('[data-slot="docblocks/group-title"]')!;
  expect(title.style.fontSize).toBe("24px");
  expect(title.style.fontWeight).toBe("700");
  const anchors = view.querySelectorAll("a[href]");
  expect([...anchors].map((a) => a.textContent)).toEqual(["Open", "Open", "Open"]);
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  fireEvent.mouseDown(anchors[0]!);
  fireEvent.click(anchors[0]!);
  expect(open).toHaveBeenCalledOnce();
});

it("selects a line under a container border and sets arrows without resetting bends", () => {
  const doc = createDoc({ id: "arrows" });
  const parent = doc.insertBlock("surface");
  const points: [number, number][] = [[0, 0]];
  const id = doc.insertBlock(
    "connector",
    { start: { x: -80, y: 0 }, end: { x: 80, y: 0 }, points, arrowHead: "none" },
    { parent }
  );
  const group = doc.insertBlock("group", { members: [] }, { parent });
  doc.setGeometry(group, { x: 0, y: 50, w: 200, h: 100 });
  const { view } = renderCanvas(doc);
  pressAt(view, { x: -40, y: 0 });
  fireEvent.click(screen.getByRole("button", { name: "Arrows at both ends" }));
  expect(doc.getBlock(id)).toMatchObject({ attrs: { arrowStart: "arrow", arrowHead: "arrow", points } });
  doc.undo();
  expect(doc.getBlock(id)).toMatchObject({ attrs: { arrowHead: "none", points } });
});

it("hits the placed image box and uses the canvas renderer instead of page controls", () => {
  const doc = createDoc({ id: "placed" });
  const parent = doc.insertBlock("surface");
  const id = doc.insertBlock("image", { src: "opaque" }, { parent });
  doc.setGeometry(id, { x: 0, y: 0, w: 200, h: 100 });
  const { view } = renderCanvas(doc);
  expect(pressHitAt(doc, { x: 50, y: 20 }, 1)?.id).toBe(id);
  expect(view.querySelector('[data-slot="docblocks/canvas-image"]')).not.toBeNull();
});
