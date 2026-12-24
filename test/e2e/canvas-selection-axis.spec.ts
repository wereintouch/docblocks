import { expect, test } from "@playwright/test";

import { canvasView, toCanvas, twoPanes } from "./helpers";

test("selection rings share the item and handle axis at different zoom levels", async ({ browser }) => {
  const { a, close } = await twoPanes(browser, "selection-axis");
  try {
    await toCanvas(a, "a");
    const ids = await a.evaluate(() => {
      const doc = window.__paneDocs?.a;
      if (!doc) throw new Error("Document is not mounted");
      const surface =
        Object.entries(doc.toJSON().blocks).find(([, block]) => block.type === "surface")?.[0] ??
        doc.insertBlock("surface");
      const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
      const group = doc.insertBlock("group", { members: [] }, { parent: surface });
      const frame = doc.insertBlock("frame", undefined, { parent: surface });
      doc.setGeometry(shape, { x: -220, y: 0, w: 120, h: 80 });
      doc.setGeometry(group, { x: 0, y: 0, w: 120, h: 80 });
      doc.setGeometry(frame, { x: 220, y: 0, w: 120, h: 80 });
      return [shape, group, frame];
    });
    const view = canvasView(a, "a");
    const zoom = view.getByRole("toolbar", { name: "Zoom" });
    for (const step of [false, true]) {
      if (step) {
        await zoom.getByLabel("Zoom out").click();
        await zoom.getByLabel("Zoom out").click();
      }
      for (const id of ids) {
        const item = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
        const rect = (await item.boundingBox())!;
        await a.mouse.click(rect.x + rect.width / 2, rect.y + 1);
        await expect(item).toHaveAttribute("data-selected", "true");
        for (const width of [1, 3]) {
          const geometry = await item.evaluate((element, strokeWidth) => {
            element.style.setProperty("--docblocks-canvas-selection-border-color", "#ff00ff");
            if (strokeWidth === 1) element.style.removeProperty("--docblocks-canvas-selection-border-width");
            else element.style.setProperty("--docblocks-canvas-selection-border-width", `${strokeWidth}px`);
            const svg = element.querySelector<SVGSVGElement>('[data-slot="docblocks/canvas-selection-ring"]')!;
            const ring = svg.querySelector<SVGRectElement>("rect")!;
            const box = element.getBoundingClientRect();
            const svgBox = svg.getBoundingClientRect();
            const boundary =
              element.querySelector<HTMLElement>('[data-slot="docblocks/frame-boundary"]') ??
              element.firstElementChild?.firstElementChild;
            return {
              width: parseFloat(getComputedStyle(ring).strokeWidth),
              noViewBox: !svg.hasAttribute("viewBox"),
              pointerEvents: getComputedStyle(svg).pointerEvents,
              overflow: getComputedStyle(svg).overflow,
              alignment: [
                svgBox.left - box.left,
                svgBox.top - box.top,
                svgBox.right - box.right,
                svgBox.bottom - box.bottom,
              ],
              shadow: boundary instanceof HTMLElement ? getComputedStyle(boundary).boxShadow : "none",
            };
          }, width);
          expect(geometry.width).toBe(width);
          expect(geometry.noViewBox).toBe(true);
          expect(geometry.pointerEvents).toBe("none");
          expect(geometry.overflow).toBe("visible");
          for (const delta of geometry.alignment) expect(Math.abs(delta)).toBeLessThan(0.1);
          expect(geometry.shadow).toBe("none");

          const box = (await item.boundingBox())!;
          const clip = {
            x: Math.floor(box.x - 8),
            y: Math.floor(box.y - 8),
            width: Math.ceil(box.x + box.width + 8) - Math.floor(box.x - 8),
            height: Math.ceil(box.y + box.height + 8) - Math.floor(box.y - 8),
          };
          const screenshot = await a.screenshot({ clip, scale: "css" });
          const profiles = await a.evaluate(
            async ({ data, clip, box }) => {
              const image = new Image();
              image.src = `data:image/png;base64,${data}`;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = image.width;
              canvas.height = image.height;
              const context = canvas.getContext("2d")!;
              context.drawImage(image, 0, 0);
              const pixels = context.getImageData(0, 0, image.width, image.height).data;
              return ["top", "bottom", "left", "right"].map((edge) => {
                const horizontal = edge === "top" || edge === "bottom";
                const axis = horizontal
                  ? (edge === "top" ? box.y : box.y + box.height) - clip.y
                  : (edge === "left" ? box.x : box.x + box.width) - clip.x;
                const along = horizontal ? box.x - clip.x + box.width / 4 : box.y - clip.y + box.height / 4;
                let mass = 0;
                let moment = 0;
                let outside = 0;
                for (let normal = Math.floor(axis) - 7; normal <= Math.floor(axis) + 7; normal++) {
                  for (let tangent = Math.floor(along); tangent < Math.floor(along) + 10; tangent++) {
                    const x = horizontal ? tangent : normal;
                    const y = horizontal ? normal : tangent;
                    const index = (y * image.width + x) * 4;
                    const weight = Math.max(0, Math.min(pixels[index]!, pixels[index + 2]!) - pixels[index + 1]!) / 255;
                    const distance = normal + 0.5 - axis;
                    mass += weight / 10;
                    moment += (weight * distance) / 10;
                    if (Math.abs(distance) > 3) outside += weight / 10;
                  }
                }
                return { mass, centroid: moment / mass, outside };
              });
            },
            { data: screenshot.toString("base64"), clip, box }
          );
          const expectedWidth = (width * box.width) / 120;
          for (const profile of profiles) {
            expect(profile.mass).toBeGreaterThan(expectedWidth * 0.65);
            expect(profile.mass).toBeLessThan(expectedWidth * 1.35 + 0.15);
            expect(Math.abs(profile.centroid)).toBeLessThan(0.6);
            expect(profile.outside).toBeLessThan(0.1);
          }
        }
        const handle = (await view.locator('[data-slot="docblocks/canvas-handle"][data-handle="n"]').boundingBox())!;
        const selected = (await item.boundingBox())!;
        expect(Math.abs(handle.x + handle.width / 2 - (selected.x + selected.width / 2))).toBeLessThan(1);
        expect(Math.abs(handle.y + handle.height / 2 - selected.y)).toBeLessThan(1);
      }
    }
  } finally {
    await close();
  }
});
