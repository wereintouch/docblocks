import { expect, test } from "@playwright/test";

import { canvasCenter, canvasView, openPane, toCanvas } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openPane(page, "a", `canvas-objects-${crypto.randomUUID()}`);
  await toCanvas(page, "a");
});

test("a linked fragment opens from the canvas and a right drag pans without moving the shape", async ({ page }) => {
  const id = await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    const parent = doc.insertBlock("surface");
    const id = doc.insertBlock("shape", { variant: "rect", text: "Read more" }, { parent });
    doc.setGeometry(id, { x: 0, y: 0, w: 200, h: 100 });
    return id;
  });
  const view = canvasView(page, "a");
  const shape = view.locator(`[data-slot="docblocks/canvas-item"][data-block-id="${id}"]`);
  await shape.click();
  const toolbar = view.getByRole("toolbar", { name: "Shape options" });
  await toolbar.getByRole("button", { name: "Bold" }).click();
  await expect(shape.locator('[data-slot="docblocks/shape-text-target"]')).toHaveCSS("font-weight", "700");
  await toolbar.getByRole("button", { name: "Edit link" }).click();
  const range = page.getByRole("textbox", { name: "Select text to link" });
  await range.focus();
  await range.press("Home");
  for (let i = 0; i < 4; i++) await range.press("Shift+ArrowRight");
  await page.getByRole("textbox", { name: "Link address" }).fill("#read");
  await page.getByRole("button", { name: "Apply link" }).click();
  const link = shape.locator("a");
  await expect(link).toHaveText("Read");
  await link.click();
  await expect(page).toHaveURL(/#read$/);
  const initial = (await shape.boundingBox())!;
  await page.mouse.move(initial.x + 15, initial.y + 15);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(initial.x + 55, initial.y + 35, { steps: 4 });
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => (await shape.boundingBox())!.x - initial.x).toBeCloseTo(40, 0);
  expect(await page.evaluate((id) => window.__paneDocs!.a!.toJSON().blocks[id]?.geometry, id)).toMatchObject({
    x: 0,
    y: 0,
  });
});

test("a connector bend remains draggable on a higher container border", async ({ page }) => {
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    const parent = doc.insertBlock("surface");
    doc.insertBlock("connector", { start: { x: -120, y: 0 }, end: { x: 120, y: 0 }, points: [[0, 0]] }, { parent });
    const group = doc.insertBlock("group", { members: [], title: "Box" }, { parent });
    doc.setGeometry(group, { x: 0, y: 60, w: 300, h: 120 });
  });
  const { x, y } = await canvasCenter(page, "a");
  await page.mouse.click(x - 60, y);
  const dot = page.locator("[data-connector-waypoint]");
  await expect(dot).toBeVisible();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 40, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const box = (await dot.boundingBox())!;
      return box.y + box.height / 2 - y;
    })
    .toBeCloseTo(40, 0);
});

test("title and connector links open and Alt-click reaches a covered line", async ({ page }) => {
  await page.evaluate(() => {
    const doc = window.__paneDocs!.a!;
    const parent = doc.insertBlock("surface");
    const group = doc.insertBlock(
      "group",
      {
        title: "Box title",
        members: [],
        fontSize: 20,
        textLinks: [{ from: 0, to: 3, text: "Box", href: "#box" }],
      },
      { parent }
    );
    doc.setGeometry(group, { x: -120, y: -80, w: 60, h: 40 });
    doc.insertBlock(
      "connector",
      {
        start: { x: -120, y: 0 },
        end: { x: 120, y: 0 },
        label: "Line label",
        textLinks: [{ from: 0, to: 4, text: "Line", href: "#line" }],
      },
      { parent }
    );
    const shape = doc.insertBlock("shape", { variant: "rect", text: "Foreground", fill: "#ffffff" }, { parent });
    doc.setGeometry(shape, { x: 80, y: 0, w: 60, h: 60 });
  });
  const view = canvasView(page, "a");
  await view.getByRole("link", { name: "Box" }).click();
  await expect(page).toHaveURL(/#box$/);
  await view.getByRole("link", { name: "Line" }).click();
  await expect(page).toHaveURL(/#line$/);
  const { x, y } = await canvasCenter(page, "a");
  await page.mouse.click(x + 80, y);
  await page.keyboard.down("Alt");
  await page.mouse.click(x + 80, y);
  await page.keyboard.up("Alt");
  await view.getByRole("button", { name: "Connector label", exact: true }).click();
  await expect(view.locator('[data-slot="docblocks/connector-label-edit"]')).toBeVisible();
});

test("the image tool uploads and places an editable image", async ({ page }) => {
  const view = canvasView(page, "a");
  const chooser = page.waitForEvent("filechooser");
  await view.getByRole("button", { name: "Image", exact: true }).click();
  const data = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]!);
  await (await chooser).setFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") });
  const image = view.locator('[data-slot="docblocks/canvas-image"] img');
  await expect(image).toBeVisible();
  await image.click();
  await expect(view.locator('[data-slot="docblocks/canvas-handles"]')).toBeVisible();
});
