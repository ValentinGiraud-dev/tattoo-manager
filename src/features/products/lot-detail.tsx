import { BackButton } from "../../components/back-button";
import type { LotSummary } from "../../stores/products-store";
import { LotPanel } from "./lot-panel";

/** Page lot : arrivée depuis l'accueil, une séance, un client ou le journal. */
export function LotDetail({
  lot,
  onEdit,
  onBack,
  onChange,
  onOpenSheet,
  onCreateSheet,
  backLabel,
}: {
  lot: LotSummary;
  onEdit: () => void;
  onBack: () => void;
  /** Ouvert depuis une fiche produit : le retour y ramène (sinon, retour d'écran). */
  backLabel?: string;
  onChange: (lot: LotSummary) => void;
  onOpenSheet: (sheetId: string) => void;
  /** Crée la fiche produit de ce lot (pré-remplie avec lui). */
  onCreateSheet: (lot: LotSummary) => void;
}) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 px-8 py-10">
      {backLabel ? (
        <button
          type="button"
          onClick={onBack}
          className="self-start text-[13px] text-fg-muted hover:text-fg"
        >
          ← {backLabel}
        </button>
      ) : (
        <BackButton listLabel="Produits" onList={onBack} />
      )}
      <LotPanel
        lot={lot}
        surface="page"
        onEdit={onEdit}
        onChange={onChange}
        onGone={onBack}
        onOpenSheet={onOpenSheet}
        onCreateSheet={onCreateSheet}
      />
    </div>
  );
}
