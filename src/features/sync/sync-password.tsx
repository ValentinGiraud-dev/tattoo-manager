import { useState, type FormEvent } from "react";
import { btnGhost, btnPrimary, fieldClass, labelClass } from "../../components/styles";
import { errorMessage } from "../../stores/security-store";
import { useSyncStore } from "../../stores/sync-store";

/** La clé des données est différente sur l'autre Mac : son mot de passe l'ouvre. */
export function SyncPassword({
  versionId,
  onCancel,
  cancelLabel = "Annuler",
}: {
  versionId: string;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const loadVersion = useSyncStore((state) => state.loadVersion);
  const busy = useSyncStore((state) => state.busy);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password === "") {
      setError("Saisis le mot de passe de l’autre Mac.");
      return;
    }
    setError(null);
    try {
      await loadVersion(versionId, password);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-medium tracking-tight">Mot de passe de l’autre Mac</h2>
        <p className="mt-1 text-[13px] text-fg-muted">
          Les données de l’autre Mac sont protégées par un autre mot de passe. Il deviendra aussi
          celui de ce Mac.
        </p>
      </div>
      <label className={labelClass}>
        Mot de passe de l’autre Mac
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
          {busy ? "Chargement… (ne ferme pas l’app)" : "Charger les données"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={btnGhost}>
          {cancelLabel}
        </button>
      </div>
    </form>
  );
}
