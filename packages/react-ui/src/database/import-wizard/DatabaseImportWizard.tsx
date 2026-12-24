import { useTranslation } from "react-i18next";

import { useEffect, useState } from "react";

import { DocblocksI18nProvider } from "../../i18n";
import { Button } from "../../shared/ui";
import { DBX_REVISION, getDatabaseExtension, validateProtocolDescriptor } from "../bridge";
import type { DatabaseImportWizardProps, ImportJobsExtension } from "../bridge";
import { gridSessionKey } from "../grid/grid-session-key";
import { ImportSession } from "./ImportSession";

const OFFER = { revision: DBX_REVISION, scalarProfile: "exact-v1" } as const;

function NegotiatedImport({ bridge, onSelect }: Pick<DatabaseImportWizardProps, "bridge" | "onSelect">) {
  const { t } = useTranslation("databaseImportReport");
  const [session, setSession] = useState<{ imports: ImportJobsExtension; retryHorizonSeconds: number }>();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let current = true;
    async function negotiate() {
      try {
        const projected = await bridge.openProjection?.(OFFER);
        if (!projected || !current || projected === bridge) return;
        const descriptor = await projected.describeProtocol();
        const capabilities = validateProtocolDescriptor(descriptor, OFFER);
        const imports = getDatabaseExtension(projected.extensions, capabilities, "imports");
        if (current && imports) setSession({ imports, retryHorizonSeconds: descriptor.retryHorizonSeconds });
      } catch {
        // Import negotiation is optional; the classic picker remains usable.
      }
    }
    void negotiate();
    return () => {
      current = false;
    };
  }, [bridge]);

  if (!session) return null;
  if (!open)
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t("launch")}
      </Button>
    );
  return (
    <section
      aria-label={t("launch")}
      data-slot="docblocks/database-import-wizard"
      className="grid min-w-0 gap-4 rounded-lg border border-border bg-background p-3 text-foreground sm:p-4"
    >
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-sm font-semibold">{t("launch")}</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
          {t("close")}
        </Button>
      </header>
      <ImportSession imports={session.imports} retryHorizonSeconds={session.retryHorizonSeconds} onSelect={onSelect} />
    </section>
  );
}

function DatabaseImportWizard({ bridge, canImport, onSelect }: DatabaseImportWizardProps) {
  if (!canImport || !bridge.openProjection) return null;
  return (
    <DocblocksI18nProvider>
      <NegotiatedImport key={gridSessionKey(bridge, "imports")} bridge={bridge} onSelect={onSelect} />
    </DocblocksI18nProvider>
  );
}

export { DatabaseImportWizard };
