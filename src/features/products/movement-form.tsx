import { useState, type FormEvent } from "react";
import { btnGhost, btnPrimary, fieldClass, labelClass } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { useProductsStore, type LotSummary } from "../../stores/products-store";
import { toast } from "../../stores/toast-store";
import { MOVEMENT_ARTICLE, MOVEMENT_LABELS, emptyToNull } from "./lot-labels";

const REMOVE_REASONS = [
  { value: "LOSS", label: "Perdues" },
  { value: "EXPIRATION", label: "Périmées" },
  { value: "RETURN", label: "Renvoyées" },
  { value: "ADJUSTMENT", label: "Comptage" },
] as const;

/** Ajouter ou retirer du stock d'un lot à usage unique. */
export function StockActions({
  lot,
  onSaved,
}: {
  lot: LotSummary;
  onSaved: (lot: LotSummary) => void;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4">
      <div>
        <h2 className="text-[14px] font-medium">Stock</h2>
        <p className="mt-1 text-[12.5px] text-fg-muted">
          Ajoute ce que tu reçois. Retire ce qui n&apos;est plus là.
        </p>
      </div>
      <AddStock lot={lot} onSaved={onSaved} />
      <RemoveStock lot={lot} onSaved={onSaved} />
    </section>
  );
}

function AddStock({ lot, onSaved }: { lot: LotSummary; onSaved: (lot: LotSummary) => void }) {
  const recordMovement = useProductsStore((state) => state.recordMovement);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError("La quantité doit être un nombre positif");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await recordMovement({
        lotId: lot.id,
        movementType: "PURCHASE",
        quantity: qty,
        reason: emptyToNull(reason),
      });
      setReason("");
      toast.success("Stock mis à jour");
      onSaved(saved);
    } catch (submitError) {
      setError(String(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <h3 className="text-[13px] font-medium">Ajouter au stock</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Quantité
          <input
            type="number"
            min={1}
            step={1}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          Raison
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Optionnel"
            className={fieldClass}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={saving} className={`${btnPrimary} self-start`}>
        {saving ? "Enregistrement…" : "Ajouter"}
      </button>
    </form>
  );
}

function RemoveStock({ lot, onSaved }: { lot: LotSummary; onSaved: (lot: LotSummary) => void }) {
  const recordMovement = useProductsStore((state) => state.recordMovement);
  const confirm = useConfirm();
  const [quantity, setQuantity] = useState("1");
  const [reasonKind, setReasonKind] = useState<(typeof REMOVE_REASONS)[number]["value"]>("LOSS");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const counting = reasonKind === "ADJUSTMENT";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError("La quantité doit être un nombre positif");
      return;
    }
    if (counting && reason.trim() === "") {
      setError("La raison est obligatoire pour un comptage");
      return;
    }
    const stored = counting ? -qty : qty;
    const ok = await confirm({
      title: `Enregistrer ${MOVEMENT_ARTICLE[reasonKind] ?? "ce retrait"} ?`,
      details: [
        `${lot.name} · lot ${lot.lotNumber}`,
        `${MOVEMENT_LABELS[reasonKind] ?? reasonKind} : -${qty}`,
        `Stock actuel : ${lot.stock}`,
        ...(reason.trim() ? [`Raison : ${reason.trim()}`] : []),
      ],
      body: "Le retrait s'ajoute à l'historique du lot. Pour le corriger, il faudra l'annuler par une entrée inverse.",
      confirmLabel: "Retirer du stock",
      cancelLabel: "Retour",
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await recordMovement({
        lotId: lot.id,
        movementType: reasonKind,
        quantity: stored,
        reason: emptyToNull(reason),
      });
      setReason("");
      toast.success("Stock mis à jour");
      onSaved(saved);
    } catch (submitError) {
      setError(String(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 border-t border-line pt-4"
    >
      <h3 className="text-[13px] font-medium">Retirer du stock</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          Quantité
          <input
            type="number"
            min={1}
            step={1}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          Motif
          <select
            value={reasonKind}
            onChange={(event) =>
              setReasonKind(event.target.value as (typeof REMOVE_REASONS)[number]["value"])
            }
            className={fieldClass}
          >
            {REMOVE_REASONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        Raison {counting ? "*" : ""}
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          required={counting}
          placeholder={counting ? "Ex. comptage" : "Optionnel"}
          className={fieldClass}
        />
      </label>
      {counting && (
        <p className="text-[12.5px] text-fg-muted">
          Indique combien tu retires après avoir compté.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={saving} className={`${btnGhost} self-start`}>
        {saving ? "Enregistrement…" : "Retirer"}
      </button>
    </form>
  );
}
