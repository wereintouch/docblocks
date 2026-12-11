import { type BlockRendererMap, Editor, EditorProvider } from "docblocks-react-ui";
import { MermaidCodeRenderer } from "docblocks-react-ui/mermaid";
import { PdfFirstPage, type PdfPreviewProps } from "docblocks-react-ui/pdf";
import { renderToStaticMarkup } from "react-dom/server";

import { type BlockId, createDoc, fromJSON } from "docblocks-core";

function renderDocument(): string {
  const doc = createDoc({ id: "consumer-doc" });
  const paragraph: BlockId = doc.insertBlock("paragraph");
  doc.insertText(paragraph, 0, "hello from the consumer");
  const restoredDoc = fromJSON(doc.toJSON());

  const renderers = { code: MermaidCodeRenderer } satisfies BlockRendererMap;
  const preview = {
    id: paragraph,
    blockType: "file",
    url: "blob:consumer-preview",
    name: "consumer-preview.pdf",
  } satisfies PdfPreviewProps;

  return renderToStaticMarkup(
    <EditorProvider doc={restoredDoc} blockRenderers={renderers} pdfPreview={PdfFirstPage}>
      <Editor view="page" />
      <PdfFirstPage {...preview} />
    </EditorProvider>
  );
}

export { renderDocument };
