import { useTranslation } from "react-i18next";

import { useState } from "react";

import type { Block, BlockId } from "docblocks-core";

import { useBlobFile } from "../blocks/use-blob-file";

const isImage = (mimeType: string) => mimeType.startsWith("image/");

function CanvasImage({ id, block }: { id: BlockId; block: Block }) {
  const { t } = useTranslation("blocks");
  const src = block.type === "image" ? block.attrs.src : "";
  const { state, ref } = useBlobFile(src, isImage, { eager: true, rendersFromUrl: isImage });
  const [failedUrl, setFailedUrl] = useState<string>();
  const resolved = (state.status === "ready" || state.status === "ready-url") && isImage(state.meta.mimeType);
  const ready = resolved && state.url !== failedUrl;
  const status = resolved && !ready ? "missing" : state.status;
  return (
    <div
      ref={ref}
      data-slot="docblocks/canvas-image"
      data-block-id={id}
      data-state={ready ? "ready" : status}
      className="flex size-full items-center justify-center"
    >
      {ready ? (
        <img
          src={state.url}
          alt={state.meta.name}
          className="size-full object-contain"
          draggable={false}
          onError={() => setFailedUrl(state.url)}
        />
      ) : (
        <span aria-busy={state.status === "loading"}>{t("image.placeholder")}</span>
      )}
    </div>
  );
}

export { CanvasImage };
