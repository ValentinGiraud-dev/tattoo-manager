import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { InfoTip } from "../../components/info-tip";
import { btnGhost, btnPrimary, cardClass } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { formatRelative, formatTimestamp } from "../../lib/format";
import { errorMessage } from "../../stores/security-store";
import { useSyncStore, type SyncPhase } from "../../stores/sync-store";
import { toast } from "../../stores/toast-store";
import { RestorePanel } from "../security/restore-panel";
import { SyncChoice } from "./sync-choice";

const STATE_LABELS: Record<SyncPhase, string> = {
  OFF: "Arrêtée",
  UP_TO_DATE: "À jour",
  TO_PUBLISH: "Changements à envoyer",
  NEWER: "Données plus récentes à charger",
  CONFLICT: "Choix à faire",
  JOIN: "Choix à faire",
  PENDING: "Des données arrivent d’iCloud",
  UPDATE_REQUIRED: "Mets à jour Tracink sur ce Mac",
  ERROR: "Interrompue",
};

export function SyncSection() {
  const { status, busy, refresh, run, setFolder } = useSyncStore();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function change(folder: string | null, message: string) {
    setError(null);
    try {
      await setFolder(folder);
      const next = useSyncStore.getState().status?.state;
      if (folder === null || next === "UP_TO_DATE") toast.success(message);
    } catch (changeError) {
      setError(errorMessage(changeError));
    }
  }

  async function choose() {
    const chosen = await open({
      directory: true,
      multiple: false,
      title: "Dossier partagé entre les deux Macs",
      defaultPath: status?.icloudFolder ?? undefined,
    });
    if (typeof chosen === "string") await change(chosen, "Synchronisation activée");
  }

  async function stop() {
    const ok = await confirm({
      title: "Arrêter la synchronisation sur ce Mac ?",
      body: "Ce Mac garde ses données mais n’enverra plus rien et ne recevra plus rien. Le dossier partagé n’est pas effacé.",
      confirmLabel: "Arrêter la synchronisation",
      tone: "danger",
    });
    if (ok) await change(null, "Synchronisation arrêtée");
  }

  const enabled = status !== null && status.folder !== null;

  return (
    <section className={`${cardClass} flex flex-col gap-4 p-4`}>
      <div className="flex items-center gap-1">
        <h2 className="text-[14px] font-medium">Synchronisation entre Macs</h2>
        <InfoTip label="Synchronisation entre Macs">
          Les données chiffrées passent par iCloud Drive. Elles partent toutes les 5 minutes, au
          verrouillage et à la fermeture. L’autre Mac les charge à son ouverture.
        </InfoTip>
      </div>

      {!status ? (
        <p className="text-[13px] text-fg-muted">Chargement…</p>
      ) : !enabled ? (
        <>
          <p className="text-[13px] text-fg-muted">
            Utilise Tracink sur deux Macs, l’un après l’autre. Les deux doivent avoir le même compte
            iCloud.
          </p>
          <div className="flex flex-wrap gap-2">
            {status.icloudFolder && (
              <button
                type="button"
                onClick={() => void change(status.icloudFolder, "Synchronisation activée")}
                disabled={busy}
                className={btnPrimary}
              >
                {busy ? "Envoi des données…" : "Activer avec iCloud Drive"}
              </button>
            )}
            <button
              type="button"
              onClick={() => void choose()}
              disabled={busy}
              className={status.icloudFolder ? btnGhost : btnPrimary}
            >
              Choisir un autre dossier…
            </button>
          </div>
          {!status.icloudFolder && (
            <p className="text-[12.5px] text-fg-muted">
              iCloud Drive n’est pas activé sur ce Mac (Réglages Système › Compte Apple › iCloud).
            </p>
          )}
        </>
      ) : (
        <>
          <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            <dt className="text-fg-faint">État</dt>
            <dd className="text-fg">{STATE_LABELS[status.state]}</dd>
            <dt className="text-fg-faint">Vérifiée</dt>
            <dd className="text-fg">
              {status.lastSyncAt
                ? `${formatTimestamp(status.lastSyncAt)} (${formatRelative(status.lastSyncAt)})`
                : "Pas encore"}
            </dd>
            <dt className="text-fg-faint">Dossier</dt>
            <dd className="break-all text-fg">
              {status.folder === status.icloudFolder ? "iCloud Drive" : status.folder}
            </dd>
          </dl>
          <p className="text-[12.5px] text-fg-muted">
            Avant de changer de Mac, ferme Tracink et laisse quelques minutes à iCloud pour finir
            l’envoi.
          </p>
          {(status.state === "CONFLICT" || status.state === "JOIN") && (
            <SyncChoice status={status} />
          )}
          {status.error && (
            <p role="alert" className="text-[13px] text-danger">
              {status.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void run()} disabled={busy} className={btnPrimary}>
              {busy ? "Synchronisation…" : "Synchroniser maintenant"}
            </button>
            <button type="button" onClick={() => void stop()} disabled={busy} className={btnGhost}>
              Arrêter
            </button>
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}

      {status?.setAsideFolder && (
        <>
          <hr className="border-line" />
          {browsing ? (
            <RestorePanel
              initialFolder={status.setAsideFolder}
              replacesData
              onRestored={() => window.location.reload()}
              onCancel={() => setBrowsing(false)}
            />
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-[12.5px] text-fg-muted">
                Des versions non gardées lors d’un conflit sont conservées sur ce Mac.
              </p>
              <div>
                <button type="button" onClick={() => setBrowsing(true)} className={btnGhost}>
                  Voir les versions écartées…
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
