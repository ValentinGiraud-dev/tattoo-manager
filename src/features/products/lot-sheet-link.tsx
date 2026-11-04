import { ArchiveMention } from "../../components/archive-controls";
import { btnGhost, btnPrimary } from "../../components/styles";
import type { LotSummary } from "../../stores/products-store";

/** Fiche à laquelle le lot est rattaché, ou l'invite à en choisir une. */
export function LotSheetLink({
  lot,
  locked,
  busy,
  showOpen,
  onOpen,
  onChange,
  onCreate,
}: {
  lot: LotSummary;
  locked: boolean;
  busy: boolean;
  /** Masqué dans la fenêtre : on est déjà sur la fiche. */
  showOpen: boolean;
  onOpen?: () => void;
  onChange: () => void;
  onCreate: () => void;
}) {
  const sheetName = [lot.productBrand, lot.productName].filter(Boolean).join(" ");

  if (!lot.productId) {
    return (
      <section
        role="note"
        className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3"
      >
        <p className="text-[13.5px] text-fg">
          <span aria-hidden="true">⚠︎ </span>
          <span className="font-medium">Lot sans fiche produit.</span> Crée sa fiche ou choisis-en
          une : sans fiche, ce lot n&apos;est pas compté dans le stock du produit.
        </p>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onCreate} className={btnPrimary}>
              Créer la fiche produit
            </button>
            <button type="button" onClick={onChange} disabled={busy} className={btnGhost}>
              Choisir une fiche existante…
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-4 py-3">
      <p className="min-w-0 flex-1 text-[13.5px]">
        <span className="text-fg-faint">Fiche produit </span>
        <span className="font-medium text-fg">
          {sheetName}
          {lot.productArchived && <ArchiveMention>fiche archivée</ArchiveMention>}
        </span>
      </p>
      {showOpen && onOpen && (
        <button type="button" onClick={onOpen} className={btnGhost}>
          Ouvrir la fiche
        </button>
      )}
      {!locked && (
        <button type="button" onClick={onChange} disabled={busy} className={btnGhost}>
          Changer…
        </button>
      )}
    </section>
  );
}
