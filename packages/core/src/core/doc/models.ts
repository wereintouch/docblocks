/** The Doc construction's types: the createDoc / openDoc options (the
 *  identity, the metadata, and the id generator). */
import type { BlockId, DocAttributeValue } from "@docblocks-core/schema";

/** Options for createDoc: document identity and metadata (all optional). */
interface CreateDocOptions {
  /** Document id; defaults to a generated id (see `generateId`). */
  id?: BlockId;
  title?: string;
  /** ISO 8601; defaults to the current time. */
  createdAt?: string;
  /**
   * The document-attributes record: the keys and the values
   * stand the boundary validation (a reserved key or an unsupported value
   * throws the typed InvalidAttributeError).
   */
  attributes?: Record<string, DocAttributeValue>;
  /** Document id generator; defaults to randomUUID. */
  generateId?: () => string;
}

/**
 * Options for openDoc: the identity of an existing document, whose state is
 * the server's (nothing but the id — the title, the dates, and the
 * attributes are document data, and an opened doc carries none of its own).
 */
interface OpenDocOptions {
  /** The existing document's id (the root block's id once the state arrives). */
  id: BlockId;
  /** Block id generator; defaults to randomUUID. */
  generateId?: () => string;
}

export type { CreateDocOptions, OpenDocOptions };
