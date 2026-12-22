import { useEffect, type ReactNode } from "react";
import { btnGhost } from "../../components/styles";
import { useSecurityStore } from "../../stores/security-store";
import { useSyncStore } from "../../stores/sync-store";
import { ScreenFrame } from "../security/screen-frame";
import { SyncChoice } from "./sync-choice";
import { SyncPassword } from "./sync-password";

const SYNC_EVERY_MS = 5 * 60 * 1000;
const PENDING_EVERY_MS = 5 * 1000;

/**
 * Au déverrouillage, compare ce Mac au dossier partagé avant d'afficher l'app :
 * travailler sur d'anciennes données créerait un conflit. Une version plus récente
 * est chargée seule quand rien n'a changé ici. Ensuite, vérifie toutes les 5 min.
 */
export function SyncGate({ children }: { children: ReactNode }) {
  const unlocked = useSecurityStore((state) => state.status?.state === "UNLOCKED");
  const { status, opened, open, run, checkOnUnlock, passwordFor, openingError } = useSyncStore();

  useEffect(() => {
    if (!unlocked) return;
    void checkOnUnlock();
    const timer = window.setInterval(() => void run(), SYNC_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [checkOnUnlock, run, unlocked]);

  const pending = status?.state === "PENDING";
  useEffect(() => {
    if (!unlocked || !pending) return;
    const again = () => void (useSyncStore.getState().opened ? run() : checkOnUnlock());
    const timer = window.setInterval(again, PENDING_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [checkOnUnlock, pending, run, unlocked]);

  if (opened) return <>{children}</>;

  const openAnyway = (
    <button type="button" onClick={open} className={btnGhost}>
      Ouvrir sans attendre
    </button>
  );

  if (openingError) {
    return (
      <ScreenFrame>
        <h1 className="text-[18px] font-medium tracking-tight">Version non chargée</h1>
        <p role="alert" className="mt-1.5 text-[13px] text-danger">
          {openingError}
        </p>
        <p className="mt-1.5 mb-4 text-[13px] text-fg-muted">
          Les données de ce Mac sont intactes, mais elles ne sont pas les plus récentes.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void checkOnUnlock()} className={btnGhost}>
            Réessayer
          </button>
          {openAnyway}
        </div>
      </ScreenFrame>
    );
  }
  if (passwordFor) {
    return (
      <ScreenFrame>
        <SyncPassword versionId={passwordFor} onCancel={open} cancelLabel="Plus tard" />
      </ScreenFrame>
    );
  }
  if (pending) {
    return (
      <ScreenFrame>
        <h1 className="text-[18px] font-medium tracking-tight">Des données arrivent d’iCloud</h1>
        <p role="status" className="mt-1.5 mb-4 text-[13px] text-fg-muted">
          Une version d’un autre Mac est en cours de téléchargement. Tracink s’ouvrira dès qu’elle
          sera là. Si tu ouvres sans attendre et que tu modifies des données, il faudra ensuite
          choisir entre les deux versions.
        </p>
        {openAnyway}
      </ScreenFrame>
    );
  }
  if (status?.state === "CONFLICT" || status?.state === "JOIN") {
    return (
      <ScreenFrame wide>
        <SyncChoice status={status} onKept={open} />
        <button type="button" onClick={open} className={`${btnGhost} mt-4`}>
          Décider plus tard
        </button>
      </ScreenFrame>
    );
  }
  return (
    <ScreenFrame>
      <p role="status" className="text-[13px] text-fg-muted">
        {status?.state === "NEWER"
          ? "Chargement des données de l’autre Mac… (ne ferme pas l’app)"
          : "Ouverture…"}
      </p>
    </ScreenFrame>
  );
}
