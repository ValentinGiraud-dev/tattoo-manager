import { btnGhost } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { formatTimestamp } from "../../lib/format";
import type { LotSummary, StockMovement } from "../../stores/products-store";
import { MOVEMENT_LABELS } from "./lot-labels";

function movementLabel(movement: StockMovement): string {
  if (movement.type === "CONSUMPTION" && movement.unitId) return "Terminé";
  return MOVEMENT_LABELS[movement.type] ?? movement.type;
}

/** Journal du stock, replié : ce n'est pas l'endroit où l'on travaille au quotidien. */
export function LotHistory({
  lot,
  movements,
  locked,
  busy,
  onUndo,
}: {
  lot: LotSummary;
  movements: StockMovement[];
  locked: boolean;
  busy: boolean;
  onUndo: (movementId: string) => Promise<boolean>;
}) {
  const confirm = useConfirm();
  const explanation = lot.singleUse
    ? "Chaque ajout et chaque retrait est noté ici. « Annuler » sert seulement à corriger une erreur."
    : "Ce qui entre et sort est noté ici. Tu n'as rien à saisir : ouvrir ou sortir une pièce le fait tout seul. « Annuler » sert seulement à corriger une erreur.";

  async function confirmUndo(movement: StockMovement) {
    const quantity = movement.quantity > 0 ? `+${movement.quantity}` : `${movement.quantity}`;
    const ok = await confirm({
      title: "Annuler cette entrée ?",
      details: [
        `${lot.name} · lot ${lot.lotNumber}`,
        `${movementLabel(movement)} · ${quantity} · ${formatTimestamp(movement.createdAt)}`,
      ],
      body: "Une entrée inverse est ajoutée. L'entrée d'origine reste visible dans l'historique.",
      confirmLabel: "Annuler l'entrée",
      cancelLabel: "Garder",
      tone: "danger",
    });
    if (!ok) return;
    await onUndo(movement.id);
  }

  return (
    <details className="rounded-lg border border-line bg-surface">
      <summary className="cursor-pointer px-4 py-3 text-[14px] font-medium">
        Historique du stock
      </summary>
      <div className="border-t border-line px-4 py-3">
        <p className="text-[12.5px] text-fg-muted">{explanation}</p>
        {movements.length === 0 ? (
          <p className="mt-3 text-[13px] text-fg-muted">Aucune entrée pour l&apos;instant.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {movements.map((movement) => (
              <li key={movement.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium">
                    {movementLabel(movement)}
                    {" · "}
                    {movement.quantity > 0 ? `+${movement.quantity}` : movement.quantity}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-fg-muted">
                    {formatTimestamp(movement.createdAt)}
                    {movement.reason ? ` · ${movement.reason}` : ""}
                  </p>
                </div>
                {!locked && (
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={busy}
                    onClick={() => void confirmUndo(movement)}
                  >
                    Annuler
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
