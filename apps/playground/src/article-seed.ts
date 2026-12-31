import { type Block, fromJSON } from "docblocks-core";

const ARTICLE_SIZE = 7180;
const SECTION_LENGTH = 40;
const PARAGRAPH = "Follow the coast to the next harbour, then continue inland along the river.";

/** Build once, outside the measured path. Each run opens a fresh binary snapshot. */
function articleSnapshot(): Uint8Array {
  const children: string[] = [];
  const blocks: Record<string, Block> = { article: { type: "root", children } };
  for (let index = 0; index < ARTICLE_SIZE; index++) {
    const id = `article-${index}`;
    children.push(id);
    const position = index % SECTION_LENGTH;
    const text = `${index + 1}. ${PARAGRAPH}`;
    const content = [{ text, marks: {} }];
    if (position === 0) {
      blocks[id] = {
        type: "heading",
        attrs: { level: 2 },
        content: [{ text: `Section ${index / SECTION_LENGTH + 1}`, marks: {} }],
      };
    } else if (position <= 4) {
      blocks[id] = { type: "list-item", attrs: { list: "number" }, content };
    } else if (position === 5) {
      blocks[id] = { type: "quote", content: [{ text: `${text} ${PARAGRAPH}`, marks: { italic: true } }] };
    } else {
      blocks[id] = { type: "paragraph", content };
    }
  }
  return fromJSON({ v: 1, id: "article", title: "Coastal routes", createdAt: "2026-01-01T00:00:00Z", blocks }).encode();
}

export { ARTICLE_SIZE, articleSnapshot };
