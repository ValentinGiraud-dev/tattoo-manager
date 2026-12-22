import { useEffect, useState, type FormEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { btnGhost, btnPrimary, fieldClass, labelClass } from "../../components/styles";
import { errorMessage } from "../../stores/security-store";
import { useSyncStore } from "../../stores/sync-store";

/** Mac neuf : récupère les données d'un autre Mac par le dossier partagé. */
export function JoinPanel({ onJoined, onCancel }: { onJoined: () => void; onCancel: () => void }) {
  const { status, busy, refresh, join } = useSyncStore();
  const [chosen, setChosen] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const folder = chosen ?? status?.icloudFolder ?? null;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function choose() {
    const result = await open({
      directory: true,
      multiple: false,
      title: "Dossier de synchronisation",
      defaultPath: folder ?? undefined,
    });
    if (typeof result === "string") setChosen(result);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!folder) {
      setError("Choisis le dossier de synchronisation.");
      return;
    }
    if (password === "") {
      setError("Saisis le mot de passe utilisé sur l’autre Mac.");
      return;
    }
    setError(null);
    try {
      await join(folder, password);
      onJoined();
    } catch (joinError) {
      setError(errorMessage(joinError));
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <div>
        <h1 className="text-[18px] font-medium tracking-tight">Synchroniser avec un autre Mac</h1>
        <p className="mt-1.5 text-[13px] text-fg-muted">
          Active d’abord la synchronisation sur l’autre Mac, dans Paramètres. Les deux Macs doivent
          utiliser le même compte iCloud.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={labelClass}>Dossier</span>
        <p className="text-[13px] break-all text-fg">
          {folder === null
            ? "Aucun dossier choisi"
            : folder === status?.icloudFolder
              ? "iCloud Drive"
              : folder}
        </p>
        <div>
          <button type="button" onClick={() => void choose()} disabled={busy} className={btnGhost}>
            Choisir un autre dossier…
          </button>
        </div>
      </div>
      <label className={labelClass}>
        Mot de passe Tracink de l’autre Mac
        <input
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={fieldClass}
        />
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={btnPrimary}>
          {busy ? "Récupération… (ne ferme pas l’app)" : "Récupérer les données"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={btnGhost}>
          Retour
        </button>
      </div>
    </form>
  );
}
