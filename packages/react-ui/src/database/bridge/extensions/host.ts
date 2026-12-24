import type { DatabaseBridge } from "../mutation-types";
import type { TableRef } from "../wire-types";

/** Host boundary for a catalog or block import. No existing table ID is required. */
interface DatabaseImportWizardProps {
  bridge: DatabaseBridge;
  /** Independent host grant to create a table. Offering import requires this grant and negotiated import support. */
  canImport: boolean;
  /**
   * Runs on successful selection. The host owns navigation or block linking. Before linking,
   * recheck the document edit grant and that the original block is still mounted. A successful
   * import can remain in the catalog without linking if the grant was revoked or the block unmounted.
   */
  onSelect: (table: TableRef) => void | Promise<void>;
}

/** Current host grants, independent of the protocol capabilities and document access. */
interface DatabaseTableGrants {
  read: boolean;
  editData: boolean;
  saveCommonView: boolean;
  managePersonalViews: boolean;
}

export type { DatabaseImportWizardProps, DatabaseTableGrants };
