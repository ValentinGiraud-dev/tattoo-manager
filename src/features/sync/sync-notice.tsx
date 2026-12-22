import { useState } from "react";
import { btnGhost, btnPrimary } from "../../components/styles";
import { useGuardedLeave } from "../../components/unsaved-changes";
import { errorMessage } from "../../stores/security-store";
import { useSyncStore } from "../../stores/sync-store";
import { useUIStore } from "../../stores/ui-store";
import { SyncPassword } from "./sync-password";

/** Bandeau en haut de l'app quand la synchronisation attend quelque chose. */
export function SyncNotice() {
  const { status, busy, loadVersion } = useSyncStore();
  const setPage = useUIStore((state) => state.setPage);
  const guardedLeave = useGuardedLeave();
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!status) return null;

  async function load(id: string) {
    setError(null);
    try {
      const outcome = await loadVersion(id);
      if (outcome.result === "PASSWORD_REQUIRED") setPasswordFor(id);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }

  const openSettings = () => void guardedLeave(() => setPage("settings"));
  let text: string;
  let action: { label: string; run: () => void; primary?: boolean } | null = null;
  switch (status.state) {
    case "NEWER": {
      const [version] = status.incoming;
      text = `Des données plus récentes viennent de « ${version.deviceName} ». Charge-les avant de continuer.`;
      action = {
        label: busy ? "Chargement…" : "Charger",
        run: () => void guardedLeave(() => void load(version.id)),
        primary: true,
      };
      break;
    }
    case "CONFLICT":
    case "JOIN":
      text = "Les deux Macs ont des données différentes. Rien n’est synchronisé d’ici ton choix.";
      action = { label: "Choisir", run: openSettings };
      break;
    case "PENDING":
      text =
        "Des données d’un autre Mac arrivent d’iCloud. Attends avant de modifier quoi que ce soit.";
      break;
    case "UPDATE_REQUIRED":
      text =
        "L’autre Mac a une version plus récente de Tracink. Mets ce Mac à jour pour synchroniser.";
      break;
    case "ERROR":
      text = `Synchronisation interrompue. ${status.error ?? ""}`;
      action = { label: "Voir", run: openSettings };
      break;
    default:
      return null;
  }

  return (
    <div className="border-b border-line bg-surface px-8 py-3">
      {passwordFor ? (
        <SyncPassword versionId={passwordFor} onCancel={() => setPasswordFor(null)} />
      ) : (
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p role="status" className="text-[13px] text-fg">
              <span aria-hidden="true" className="text-warning">
                ⚠︎{" "}
              </span>
              {text}
            </p>
            {error && (
              <p role="alert" className="mt-1 text-[13px] text-danger">
                {error}
              </p>
            )}
          </div>
          {action && (
            <button
              type="button"
              onClick={action.run}
              disabled={busy}
              className={`${action.primary ? btnPrimary : btnGhost} shrink-0`}
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
