import type { PdfPreviewProps } from "../editor-provider";
import { PDF_VIEWER_SANDBOX } from "../pdf/constants";
import { isSafeDownloadHref, stopPropagation } from "../shared/utils";

/** A sandboxed native PDF frame with an independent download of the same file. */
function NativePdf({ id, blockType, url, name, title = name }: PdfPreviewProps & { title?: string }) {
  const isFile = blockType === "file";
  const slot = `docblocks/${blockType}-pdf`;
  const downloadSlot = `${slot}-download`;
  const canDownload = isSafeDownloadHref(url);

  return (
    <div contentEditable={false} className="my-(--docblocks-block-spacing)">
      <iframe
        data-slot={slot}
        data-block-type={blockType}
        data-block-id={id}
        data-mime-type={isFile ? "application/pdf" : undefined}
        data-subtype={isFile ? undefined : "pdf"}
        sandbox={PDF_VIEWER_SANDBOX}
        src={url}
        title={title}
        className="
          block aspect-video w-full rounded-(--docblocks-image-radius) border-(length:--docblocks-table-border-width)
          border-(--docblocks-table-border-color) outline-none
        "
      />
      {canDownload && (
        <a
          data-slot={downloadSlot}
          href={url}
          download={name}
          onMouseDown={stopPropagation}
          onClick={stopPropagation}
          className="mt-2 inline-block text-sm underline underline-offset-2"
        >
          {name}
        </a>
      )}
    </div>
  );
}

export { NativePdf };
