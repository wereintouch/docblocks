import type { Doc } from "docblocks-core";

import { snapBox } from "./grid";
import { firstSurface } from "./insert";
import { autoMembership } from "./membership";
import { screenToCanvas } from "./viewport";
import type { CanvasViewportState } from "./viewport";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_WIDTH = 320;
const MAX_HEIGHT = 240;

async function imageDimensions(file: File): Promise<{ w: number; h: number }> {
  if (!IMAGE_TYPES.has(file.type)) throw new Error("Unsupported image type");
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
          reject(new Error("Invalid image dimensions"));
          return;
        }
        resolve({ w: image.naturalWidth, h: image.naturalHeight });
      };
      image.onerror = () => reject(new Error("Image decoding failed"));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function insertCanvasImage(doc: Doc, src: string, size: { w: number; h: number }, viewport: CanvasViewportState): void {
  const scale = Math.min(1, MAX_WIDTH / size.w, MAX_HEIGHT / size.h);
  const point = screenToCanvas({ x: 0, y: 0 }, viewport.zoom, viewport.pan);
  const geometry = snapBox({ ...point, w: size.w * scale, h: size.h * scale });
  doc.transact(() => {
    const surface = firstSurface(doc);
    const id = doc.insertBlock("image", { src }, { parent: surface });
    doc.setGeometry(id, geometry);
    autoMembership(doc, id);
  });
}

export { imageDimensions, insertCanvasImage };
