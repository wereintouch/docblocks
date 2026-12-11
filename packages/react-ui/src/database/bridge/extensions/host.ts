import type { DatabaseBridge } from "../mutation-types";
import type { TableRef } from "../wire-types";

/** Host boundary for a catalog or block import. No existing table ID is required. */
interface DatabaseImportWizardProps {
  bridge: DatabaseBridge;
  /** Runs on successful selection. The host owns navigation or permission-checked block linking. */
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
