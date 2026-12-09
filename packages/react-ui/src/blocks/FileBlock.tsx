import { useTranslation } from "react-i18next";

import type { ReactNode } from "react";

import type { BlockId, FileBlock as FileBlockType } from "docblocks-core";

import { useEditorContext } from "../editor-provider";
import { PDF_VIEWER_SANDBOX, isEmbeddablePdfUrl } from "../pdf/constants";
import { Card, CardContent } from "../shared/ui/Card";
import { cn } from "../shared/ui/cn";
import { File as FileIcon, LoaderCircle } from "../shared/ui/icons";
import { FileCard } from "./FileCard";
import { BLOB_PLACEHOLDER_CLASS, BLOB_PLACEHOLDER_CONTENT_CLASS, BLOB_PLACEHOLDER_SPACING } from "./blob-styles";
import { useBlobFile } from "./use-blob-file";

/** The file block's renderable MIME (the bytes' stand): the PDF stands the
 *  preview / the iframe; any other MIME stands the download card (the
 *  meta's stand over the store's `getMeta` + `downloadUrl`). A module-level
 *  const keeps the predicate's identity stable (the resolution's effect's
 *  dep). */
const FILE_RENDERS_BYTES = (mimeType: string): boolean => mimeType === "application/pdf";

/** A consumer-owned file: the document carries only its file id. */
function FileBlock({ id, block }: { id: BlockId; block: FileBlockType }) {
  const { t } = useTranslation("blocks");
  const { pdfPreview, blobLoading } = useEditorContext();
  const fileId = block.attrs.fileId;
  // Lazy resolution: the bytes resolve once the block enters the viewport's
  // preload band; the eager policy skips the gate.
  const { state: view, ref: gateRef } = useBlobFile(
    fileId,
    FILE_RENDERS_BYTES,
    blobLoading === "eager" ? { eager: true } : {}
  );

  let content: ReactNode;
  if (view.status === "loading" || view.status === "missing") {
    // Loading shows the placeholder spinner (the subtype is unknown before
    // resolution); missing keeps the static card (the id maps to no blob in
    // this store).
    content = (
      <Card
        data-slot="docblocks/file-placeholder"
        data-block-type="file"
        data-block-id={id}
        data-state={view.status}
        aria-busy={view.status === "loading"}
        className={`${BLOB_PLACEHOLDER_CLASS} ${BLOB_PLACEHOLDER_SPACING}`}
      >
        <CardContent className={BLOB_PLACEHOLDER_CONTENT_CLASS}>
          {view.status === "loading" ? (
            <LoaderCircle className={cn("size-6", view.animatePlaceholder && "animate-spin")} />
          ) : (
            <FileIcon className="size-6" />
          )}
          {t("file.placeholder")}
        </CardContent>
      </Card>
    );
  } else if (view.status === "ready-meta") {
    // The meta-only view (the store's `getMeta` + `downloadUrl`): the card
    // links to the store's download URL; the bytes were never fetched.
    content = <FileCard id={id} fileId={fileId} blockType="file" url={view.url} name={view.meta.name} subtype="file" />;
  } else {
    const { url, meta } = view;
    if (meta.mimeType === "application/pdf" && pdfPreview !== null) {
      const Preview = pdfPreview;
      content = <Preview id={id} blockType="file" url={url} name={meta.name} />;
    } else if (meta.mimeType === "application/pdf" && isEmbeddablePdfUrl(url)) {
      content = (
        <iframe
          data-slot="docblocks/file-pdf"
          data-block-type="file"
          data-block-id={id}
          data-mime-type="application/pdf"
          sandbox={PDF_VIEWER_SANDBOX}
          src={url}
          title={meta.name}
          className="
            my-(--docblocks-block-spacing) block aspect-video w-full rounded-(--docblocks-image-radius)
            border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) outline-none
          "
        />
      );
    } else {
      content = (
        <FileCard
          id={id}
          fileId={fileId}
          blockType="file"
          url={url}
          name={meta.name}
          subtype={meta.mimeType === "application/pdf" ? "pdf" : "file"}
        />
      );
    }
  }

  // Stable wrapper: the viewport gate observes this element across the
  // placeholder/ready swap, so the gate's target survives the swap and the
  // store-change re-read keeps tracking the block's actual position.
  return <div ref={gateRef}>{content}</div>;
}

export { FileBlock };
