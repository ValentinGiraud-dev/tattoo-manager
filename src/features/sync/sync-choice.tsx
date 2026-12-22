import { useState } from "react";
import { btnGhost } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { formatTimestamp } from "../../lib/format";
import { errorMessage } from "../../stores/security-store";
import { useSyncStore, type SyncStatus, type SyncVersion } from "../../stores/sync-store";
import { toast } from "../../stores/toast-store";
import { SyncPassword } from "./sync-password";

function changesLabel(count: number | null): string | null {
  if (count === null || count === 0) return null;
  return `${count} changement${count > 1 ? "s" : ""} depuis la dernière version commune`;
}

function versionLines(version: SyncVersion): string[] {
  return [
    `« ${version.deviceName} » · ${formatTimestamp(version.createdAt)}`,
    `${version.documents} document${version.documents > 1 ? "s" : ""}`,
    changesLabel(version.changes),
  ].filter((line) => line !== null);
}

const SET_ASIDE =
  "La version non gardée est mise de côté. Tu pourras la restaurer depuis Paramètres › Synchronisation.";

/** Deux versions différentes : aucune fusion, l'utilisatrice en garde une. */
export function SyncChoice({ status, onKept }: { status: SyncStatus; onKept?: () => void }) {
  const { loadVersion, keepLocal, busy } = useSyncStore();
  const confirm = useConfirm();
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const first = status.state === "JOIN";

  async function takeOther(version: SyncVersion) {
    const ok = await confirm({
      title: `Remplacer les données de ce Mac par celles de « ${version.deviceName} » ?`,
      details: versionLines(version),
      body: "Clients, séances, stock, documents et mot de passe seront ceux de l’autre Mac.",
      warning: SET_ASIDE,
      confirmLabel: "Remplacer les données de ce Mac",
      tone: "danger",
      typeToConfirm: "REMPLACER",
    });
    if (!ok) return;
    setError(null);
    try {
      const outcome = await loadVersion(version.id);
      if (outcome.result === "PASSWORD_REQUIRED") setPasswordFor(version.id);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }

  async function keepThis() {
    const ok = await confirm({
      title: "Garder les données de ce Mac ?",
      details: status.incoming.map((version) => versionLines(version).join(" · ")),
      body: "L’autre Mac recevra les données de celui-ci à sa prochaine ouverture.",
      warning: SET_ASIDE,
      confirmLabel: "Garder les données de ce Mac",
      tone: "danger",
      typeToConfirm: "REMPLACER",
    });
    if (!ok) return;
    setError(null);
    try {
      await keepLocal();
      toast.success("Données de ce Mac gardées");
      onKept?.();
    } catch (keepError) {
      setError(errorMessage(keepError));
    }
  }

  if (passwordFor) {
    return <SyncPassword versionId={passwordFor} onCancel={() => setPasswordFor(null)} />;
  }

  const local = changesLabel(status.localChanges);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-[16px] font-medium tracking-tight">
          {first ? "Quelles données garder ?" : "Les deux Macs ont changé"}
        </h2>
        <p className="mt-1 text-[13px] text-fg-muted">
          {first
            ? "Ce Mac et le dossier de synchronisation ont chacun des données."
            : "Des données ont été modifiées sur les deux Macs sans avoir été synchronisées."}{" "}
          Tracink ne les mélange pas : choisis la version à garder, puis ressaisis ce qui manque.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        <li className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5 text-[13px]">
          <div className="min-w-0">
            <p className="font-medium text-fg">Ce Mac (« {status.deviceName} »)</p>
            {local && <p className="text-[12.5px] text-fg-muted">{local}</p>}
          </div>
          <button
            type="button"
            onClick={() => void keepThis()}
            disabled={busy}
            className={btnGhost}
          >
            Garder ce Mac
          </button>
        </li>
        {status.incoming.map((version) => {
          const [title, ...rest] = versionLines(version);
          return (
            <li
              key={version.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5 text-[13px]"
            >
              <div className="min-w-0">
                <p className="font-medium text-fg">{title}</p>
                <p className="text-[12.5px] text-fg-muted">{rest.join(" · ")}</p>
              </div>
              <button
                type="button"
                onClick={() => void takeOther(version)}
                disabled={busy}
                className={btnGhost}
              >
                Prendre cette version
              </button>
            </li>
          );
        })}
      </ul>
      {busy && (
        <p role="status" className="text-[13px] text-fg-muted">
          En cours… (ne ferme pas l’app)
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
