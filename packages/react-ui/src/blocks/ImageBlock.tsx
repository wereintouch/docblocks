import { useTranslation } from "react-i18next";

import type { ReactNode } from "react";

import type { BlockId, ImageBlock as ImageBlockType } from "docblocks-core";

import { useEditorContext } from "../editor-provider";
import { PDF_VIEWER_SANDBOX, isEmbeddablePdfUrl } from "../pdf/constants";
import { Card, CardContent } from "../shared/ui/Card";
import { cn } from "../shared/ui/cn";
import { Image as ImageIcon, LoaderCircle } from "../shared/ui/icons";
import { FileCard } from "./FileCard";
import { ImageFigure } from "./ImageFigure";
import { BLOB_PLACEHOLDER_CLASS, BLOB_PLACEHOLDER_CONTENT_CLASS, blobPlaceholderAspect } from "./blob-styles";
import { useBlobFile } from "./use-blob-file";

/** The image block's renderable MIME (the bytes' stand): the image stands
 *  the `<img>`, the PDF the preview / the iframe; any other MIME stands the
 *  download card (the meta's stand over the store's `getMeta` +
 *  `downloadUrl`). A module-level const keeps the predicate's identity
 *  stable (the resolution's effect's dep). */
const IMAGE_RENDERS_BYTES = (mimeType: string): boolean =>
  mimeType.startsWith("image/") || mimeType === "application/pdf";

/** The MIME the `<img>` renders straight from the store's `downloadUrl`: the
 *  browser's own cacheable subrequest over the consumer's URL. The PDF keeps
 *  the bytes' path (the preview and the iframe read the payload). A
 *  module-level const keeps the predicate's identity stable (the
 *  resolution's effect's dep). */
const IMAGE_RENDERS_URL = (mimeType: string): boolean => mimeType.startsWith("image/");

/**
 * An image: the <img> src comes from the consumer's blob store (the key is
 * opaque; resolution is a consumer-side concern). The store's MIME metadata
 * decides the rendering: images stand the <img>, PDF an iframe viewer, and
 * legacy non-image payloads the download card. An image resolves from the
 * store's `downloadUrl` when it supplies one — the browser fetches and
 * caches it natively instead of the library's `get` + object URL. While the
 * id is unknown or the get is in flight the block renders a structural
 * placeholder card instead of a broken <img>. A transient read failure on a
 * resolved view keeps the last successful figure (a definitive store
 * rejection, signalled with `BlobNotFoundError`, discards it for the
 * missing card). The placeholder and the resolved content share one stable
 * wrapper: the viewport's lazy gate observes that wrapper across the swap.
 */
function ImageBlock({ id, block }: { id: BlockId; block: ImageBlockType }) {
  const { t } = useTranslation("blocks");
  const { pdfPreview, blobLoading } = useEditorContext();
  const src = block.attrs.src;
  // Lazy resolution: the bytes resolve once the block enters the viewport's
  // preload band; the eager policy skips the gate. The store's direct URL
  // needs no gate of its own (the `<img>`'s native lazy loading defers the
  // fetch).
  const { state: file, ref: gateRef } = useBlobFile(src, IMAGE_RENDERS_BYTES, {
    eager: blobLoading === "eager",
    rendersFromUrl: IMAGE_RENDERS_URL,
  });

  let content: ReactNode;
  if (file.status === "loading" || file.status === "missing") {
    // Loading shows the placeholder spinner (the subtype is unknown before
    // resolution — the pdf / file payloads render their own views over the
    // ready state); missing keeps the static card (the id maps to no blob in
    // this store). The metadata's dimensions reserve the aspect ratio while
    // the bytes wait.
    content = (
      <Card
        data-slot="docblocks/image-placeholder"
        data-block-type="image"
        data-block-id={id}
        data-state={file.status}
        aria-busy={file.status === "loading"}
        className={BLOB_PLACEHOLDER_CLASS}
        style={file.status === "loading" ? blobPlaceholderAspect(file.meta) : undefined}
      >
        <CardContent className={BLOB_PLACEHOLDER_CONTENT_CLASS}>
          {file.status === "loading" ? (
            <LoaderCircle className={cn("size-6", file.animatePlaceholder && "animate-spin")} />
          ) : (
            <ImageIcon className="size-6" />
          )}
          {t("image.placeholder")}
        </CardContent>
      </Card>
    );
  } else if (file.status === "ready-url") {
    // The store's direct URL (the browser's own cacheable subrequest): the
    // image renders straight from it — no bytes in the JS heap.
    content = (
      <ImageFigure
        id={id}
        block={block}
        url={file.url}
        name={file.meta.name}
        width={file.meta.width}
        height={file.meta.height}
      />
    );
  } else if (file.status === "ready-meta") {
    // The meta-only view (the store's `getMeta` + `downloadUrl`): the card
    // links to the store's download URL — the bytes were never fetched.
    content = <FileCard id={id} fileId={src} blockType="image" url={file.url} name={file.meta.name} subtype="file" />;
  } else {
    const { url, meta } = file;
    const name = meta.name;
    if (meta.mimeType === "application/pdf") {
      // The consumer's PDF preview renderer (the `pdfPreview` provider
      // prop) takes over the whole figure; without it the native iframe
      // stands.
      if (pdfPreview !== null) {
        const Preview = pdfPreview;
        content = <Preview id={id} blockType="image" url={url} name={name} />;
      } else if (!isEmbeddablePdfUrl(url)) {
        // The native iframe stands over http(s) or the library-owned
        // object URL; other schemes stand the download card.
        content = <FileCard id={id} fileId={src} blockType="image" url={url} name={name} subtype="pdf" />;
      } else {
        content = (
          <iframe
            data-slot="docblocks/image-pdf"
            data-block-type="image"
            data-block-id={id}
            data-subtype="pdf"
            sandbox={PDF_VIEWER_SANDBOX}
            src={url}
            title={name ?? t("image.document")}
            className="
              my-(--docblocks-block-spacing) block aspect-video w-full rounded-(--docblocks-image-radius)
              border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) outline-none
            "
          />
        );
      }
    } else if (!meta.mimeType.startsWith("image/")) {
      content = <FileCard id={id} fileId={src} blockType="image" url={url} name={name} subtype="file" />;
    } else {
      content = <ImageFigure id={id} block={block} url={url} name={name} width={meta.width} height={meta.height} />;
    }
  }

  // Stable wrapper: the viewport gate observes this element across the
  // placeholder/figure swap, so the gate's target survives the swap and
  // keeps tracking the block's moves for the store-change re-read.
  return <div ref={gateRef}>{content}</div>;
}

export { ImageBlock };
