// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { CREATED_AT, renderScene, windowOf } from "./frame-page.helpers";

function surfaceOf(box: HTMLElement) {
  const content = box.querySelector<HTMLElement>('[data-slot="docblocks/frame-window-content"]')!;
  return { anchor: content.firstElementChild as HTMLElement, surface: content.parentElement! };
}

function copyOf(box: HTMLElement, id: string) {
  return box.querySelector<HTMLElement>(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`)!;
}

describe("embedded frame geometry", () => {
  it("keeps world coordinates and the grid phase at the default zoom", () => {
    const { a, pageFrame } = renderScene();
    const box = windowOf(pageFrame);
    const { anchor, surface } = surfaceOf(box);
    expect(box.style.width).toBe("300px");
    expect(box.className).toContain("--docblocks-canvas-group-border-color");
    expect(box.className).toContain("overflow-auto");
    expect(anchor.style.left).toBe("50px");
    expect(anchor.style.top).toBe("50px");
    expect(copyOf(box, a).style.left).toBe("calc(50% + 10px)");
    expect(copyOf(box, a).style.top).toBe("calc(50% + 20px)");
    expect(surface.style.width).toBe("300px");
    expect(surface.style.height).toBe("200px");
    expect(surface.style.transform).toBe("");
    expect(surface.style.backgroundColor).toBe("var(--docblocks-canvas-background)");
    expect(surface.style.backgroundPosition).toBe("0px 0px");
  });

  it("clips the surface at the frame boundary without moving distant shapes", () => {
    const { b, pageFrame } = renderScene();
    const box = windowOf(pageFrame);
    expect(copyOf(box, b).style.left).toBe("calc(50% + 1000px)");
    expect(copyOf(box, b).style.top).toBe("calc(50% + 1000px)");
    expect(box.firstElementChild?.className).toContain("overflow-clip");
  });

  it("excludes the referenced frame from its own window", () => {
    const { frame, pageFrame } = renderScene();
    expect(windowOf(pageFrame).querySelector(`[data-slot="docblocks/frame"][data-block-id="${frame}"]`)).toBeNull();
  });

  it("updates the copy when a shape moves on the canvas", () => {
    const { a, doc, pageFrame } = renderScene();
    const box = windowOf(pageFrame);
    expect(copyOf(box, a).style.left).toBe("calc(50% + 10px)");
    act(() => doc.setGeometry(a, { x: 25, y: 20, w: 50, h: 50 }));
    expect(copyOf(box, a).style.left).toBe("calc(50% + 25px)");
  });
});

describe("frame zoom", () => {
  it("scales the scroll area while preserving world coordinates and the grid phase", () => {
    const { pageFrame } = renderScene();
    const box = windowOf(pageFrame);
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    const clip = box.firstElementChild as HTMLElement;
    expect(clip.style.width).toBe("225px");
    expect(clip.style.height).toBe("150px");
    const { anchor, surface } = surfaceOf(box);
    expect(surface.style.width).toBe("300px");
    expect(surface.style.height).toBe("200px");
    expect(surface.style.transform).toBe("scale(0.75)");
    expect(anchor.style.left).toBe("50px");
    expect(anchor.style.top).toBe("50px");
    expect(surface.style.backgroundPosition).toBe("0px 0px");
  });

  it("resets manual zoom to the frame's own width", () => {
    const { pageFrame } = renderScene();
    const box = windowOf(pageFrame);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(box.style.width).toBe("375px");
    fireEvent.click(screen.getByRole("button", { name: /^Reset zoom/ }));
    expect(box.style.width).toBe("300px");
  });
});

describe("frame accessibility", () => {
  it("labels the region with the referenced frame title", () => {
    renderScene();
    expect(screen.getByRole("region", { name: "Frame: The frame" })).toBeDefined();
  });

  it("provides a default label for an untitled frame", () => {
    const doc = createDoc({ id: "frame-page-aria-default-doc", createdAt: CREATED_AT });
    const surface = doc.insertBlock("surface");
    const frame = doc.insertBlock("frame", undefined, { parent: surface });
    doc.setGeometry(frame, { x: 0, y: 0, w: 300, h: 200 });
    doc.insertBlock("frame", { frameId: frame });
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    expect(screen.getByRole("region", { name: "Frame" })).toBeDefined();
  });
});
