/** The connector path's options (the custom route's stand). */
import type { Box } from "../models";

interface ConnectorPathOptions {
  /** The surface's sibling boxes (the orthogonal's avoidance). */
  obstacles?: readonly Box[];
  /** The reader's stored bends (the custom route — the avoidance off). */
  custom?: readonly [number, number][];
  /** The live segment drag (the stepped parallel move over the route). */
  segment?: { index: number; delta: number } | null;
}

export type { ConnectorPathOptions };
