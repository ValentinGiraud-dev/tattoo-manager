import { useState, type ReactNode } from "react";
import { DateSelector } from "../../components/date-selector";
import { btnGhost, btnPrimary, labelClass } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { formatIsoDate } from "../../lib/format";
import { todayIso } from "../../stores/billing-store";
import type { LotSummary, UnitView } from "../../stores/products-store";
import {
  EXIT_LABELS,
  OPENED_EXIT_CHOICES,
  SEALED_EXIT_CHOICES,
  groupPieces,
  pieceSummary,
} from "./lot-labels";

const EXIT_BODY = "La pièce sort du stock et ne sera plus proposée dans les séances.";

function unitState(unit: UnitView): string {
  if (!unit.inStock) return EXIT_LABELS[unit.exitType ?? ""] ?? "Sortie";
  return unit.openedAt ? `ouverte le ${formatIsoDate(unit.openedAt)}` : "scellée";
}

function PieceDateForm({
  id,
  value,
  submitLabel,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  id: string;
  value: string | null;
  submitLabel: string;
  busy: boolean;
  onChange: (value: string | null) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const currentYear = new Date().getFullYear();
  return (
    <div className="mt-3 flex flex-col gap-3">
      <div>
        <label className={labelClass} htmlFor={id}>
          Ouvert le
        </label>
        <DateSelector
          id={id}
          value={value}
          onChange={onChange}
          placeholder="JJ/MM/AAAA"
          minYear={currentYear - 10}
          maxYear={currentYear}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy} onClick={onSubmit}>
          {submitLabel}
        </button>
        <button type="button" className={btnGhost} disabled={busy} onClick={onCancel}>
          Annuler
        </button>
      </div>
    </div>
  );
}

/**
 * Pièces d'un lot à usage multiple, rangées par état.
 * Une seule action visible à la fois : ouvrir, ou sortir du stock.
 */
export function LotPieces({
  lot,
  units,
  locked,
  busy,
  onOpen,
  onExit,
  onRestock,
}: {
  lot: LotSummary;
  units: UnitView[];
  locked: boolean;
  busy: boolean;
  onOpen: (unitId: string, date: string) => Promise<boolean>;
  onExit: (unitId: string, type: string) => Promise<boolean>;
  onRestock: (movementId: string) => Promise<boolean>;
}) {
  const confirm = useConfirm();
  const numbered = units.map((unit, index) => ({ ...unit, position: index + 1 }));
  const { opened, sealed, exited } = groupPieces(numbered);
  const [draft, setDraft] = useState<{
    id: string;
    mode: "open" | "date";
    value: string | null;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function saveDate(unitId: string) {
    const date = draft?.id === unitId ? draft.value : null;
    if (!date) {
      setFormError("La date d'ouverture est obligatoire");
      return;
    }
    setFormError(null);
    const ok = await onOpen(unitId, date);
    if (ok) setDraft(null);
  }

  async function confirmExit(unit: UnitView & { position: number }, sealedPiece: boolean) {
    const result = await confirm({
      title: sealedPiece ? "Sortir cette pièce sans l'ouvrir ?" : "Sortir cette pièce du stock ?",
      details: [
        `${lot.name} · lot ${lot.lotNumber}`,
        `Pièce ${unit.position} · ${unitState(unit)}`,
      ],
      body: EXIT_BODY,
      choices: sealedPiece ? SEALED_EXIT_CHOICES : OPENED_EXIT_CHOICES,
      confirmLabel: "Sortir du stock",
      cancelLabel: "Retour",
      tone: "danger",
    });
    if (!result?.choice) return;
    await onExit(unit.id, result.choice);
  }

  async function confirmRestock(unit: UnitView & { position: number }) {
    const movementId = unit.exitMovementId;
    if (!movementId) return;
    const ok = await confirm({
      title: "Remettre cette pièce en stock ?",
      details: [
        `${lot.name} · lot ${lot.lotNumber}`,
        `Pièce ${unit.position} · ${unitState(unit)}`,
      ],
      body: "La sortie est annulée. L'historique garde la sortie et son annulation.",
      confirmLabel: "Remettre en stock",
      cancelLabel: "Retour",
    });
    if (!ok) return;
    await onRestock(movementId);
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[14px] font-medium">Pièces</h2>
        <p className="mt-1 text-[13px] text-fg-muted">
          {pieceSummary(opened.length, sealed.length)}
        </p>
        <p className="mt-1 text-[12.5px] text-fg-muted">
          Une pièce scellée s&apos;ouvre le jour où tu t&apos;en sers. Tu la sors du stock quand
          elle est finie, perdue, périmée ou renvoyée.
        </p>
      </div>

      {formError && (
        <p role="alert" className="text-[13px] text-danger">
          {formError}
        </p>
      )}

      {opened.length > 0 && (
        <PieceGroup title="Ouvertes">
          {opened.map((unit) => {
            const frozen = unit.usedInSessions && unit.openedAt !== null;
            const editing = draft?.id === unit.id && draft.mode === "date";
            return (
              <li key={unit.id} className="px-4 py-3">
                <p className="text-[14px] font-medium">Pièce {unit.position}</p>
                <p className="mt-0.5 text-[12.5px] text-fg-muted">
                  Ouverte le {formatIsoDate(unit.openedAt ?? "")} · à utiliser jusqu&apos;au{" "}
                  {formatIsoDate(unit.usefulUntil)}
                </p>
                {unit.expired && (
                  <p className="mt-1.5 text-[12.5px] text-warning">
                    <span aria-hidden="true">⚠︎ </span>
                    Délai après ouverture ou péremption dépassé.
                  </p>
                )}
                {frozen && (
                  <p className="mt-2 text-[12.5px] text-fg-muted">
                    Date d&apos;ouverture figée : la pièce a déjà servi en séance.
                  </p>
                )}
                {!frozen && editing && (
                  <PieceDateForm
                    id={`open-${unit.id}`}
                    value={draft.value}
                    submitLabel="Enregistrer la date"
                    busy={busy}
                    onChange={(value) => setDraft({ id: unit.id, mode: "date", value })}
                    onSubmit={() => void saveDate(unit.id)}
                    onCancel={() => {
                      setDraft(null);
                      setFormError(null);
                    }}
                  />
                )}
                {!locked && !editing && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!frozen && !editing && (
                      <button
                        type="button"
                        className={btnGhost}
                        disabled={busy}
                        onClick={() => {
                          setFormError(null);
                          setDraft({ id: unit.id, mode: "date", value: unit.openedAt });
                        }}
                      >
                        Changer la date
                      </button>
                    )}
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={busy}
                      onClick={() => void confirmExit(unit, false)}
                    >
                      Sortir du stock
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </PieceGroup>
      )}

      {sealed.length > 0 && (
        <PieceGroup title="Scellées">
          {sealed.map((unit) => {
            const opening = draft?.id === unit.id && draft.mode === "open";
            return (
              <li key={unit.id} className="px-4 py-3">
                <p className="text-[14px] font-medium">Pièce {unit.position}</p>
                <p className="mt-0.5 text-[12.5px] text-fg-muted">Scellée</p>
                {unit.expired && (
                  <p className="mt-1.5 text-[12.5px] text-warning">
                    <span aria-hidden="true">⚠︎ </span>
                    Date de péremption dépassée.
                  </p>
                )}
                {!locked &&
                  (opening ? (
                    <PieceDateForm
                      id={`open-${unit.id}`}
                      value={draft.value}
                      submitLabel="Enregistrer l'ouverture"
                      busy={busy}
                      onChange={(value) => setDraft({ id: unit.id, mode: "open", value })}
                      onSubmit={() => void saveDate(unit.id)}
                      onCancel={() => {
                        setDraft(null);
                        setFormError(null);
                      }}
                    />
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        className={btnPrimary}
                        disabled={busy}
                        onClick={() => {
                          setFormError(null);
                          setDraft({ id: unit.id, mode: "open", value: todayIso() });
                        }}
                      >
                        Ouvrir
                      </button>
                      <button
                        type="button"
                        className="text-[13px] text-fg-muted underline-offset-2 hover:underline disabled:opacity-45"
                        disabled={busy}
                        onClick={() => void confirmExit(unit, true)}
                      >
                        Sortir sans ouvrir
                      </button>
                    </div>
                  ))}
              </li>
            );
          })}
        </PieceGroup>
      )}

      {exited.length > 0 && (
        <details className="rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-[14px] font-medium">
            {exited.length === 1 ? "1 pièce sortie" : `${exited.length} pièces sorties`}
          </summary>
          <ul className="border-t border-line">
            {exited.map((unit, index) => (
              <li
                key={unit.id}
                className={index > 0 ? "border-t border-line px-4 py-3" : "px-4 py-3"}
              >
                <p className="text-[14px] font-medium">Pièce {unit.position}</p>
                <p className="mt-0.5 text-[12.5px] text-fg-muted">
                  {EXIT_LABELS[unit.exitType ?? ""] ?? "Sortie"}
                </p>
                {!locked && unit.exitMovementId && (
                  <button
                    type="button"
                    className={`${btnGhost} mt-3`}
                    disabled={busy}
                    onClick={() => void confirmRestock(unit)}
                  >
                    Remettre en stock
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function PieceGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-medium text-fg-muted">{title}</h3>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {children}
      </ul>
    </div>
  );
}
