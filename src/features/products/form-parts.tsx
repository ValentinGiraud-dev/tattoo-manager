import type { ReactNode } from "react";
import { InfoTip } from "../../components/info-tip";
import { fieldClass, labelClass } from "../../components/styles";
import { CONTENT_UNITS } from "./lot-labels";

/** En-tête d'un formulaire de Produits : retour et titre. */
export function FormHeader({
  title,
  onBack,
  titleId,
}: {
  title: string;
  onBack: () => void;
  titleId?: string;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-4 text-[13px] text-fg-muted hover:text-fg"
      >
        ← Retour
      </button>
      <h1 id={titleId} className="text-[24px] font-medium tracking-tight">
        {title}
      </h1>
    </div>
  );
}

/** Contenance d'une pièce : nombre et unité, tous deux facultatifs. */
export function ContentFields({
  amount,
  unit,
  onAmount,
  onUnit,
  disabled = false,
}: {
  amount: string;
  unit: string;
  onAmount: (value: string) => void;
  onUnit: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-end gap-2">
      <label className={`${labelClass} min-w-0 flex-1`}>
        <span className="inline-flex items-center gap-0.5">
          Contenance
          <InfoTip label="Contenance">
            Taille d&apos;une pièce. Les prochains lots la recopient. Le stock continue de compter
            les pièces.
          </InfoTip>
        </span>
        <input
          type="number"
          min={1}
          max={100000}
          step={1}
          inputMode="numeric"
          value={amount}
          onChange={(event) => onAmount(event.target.value)}
          disabled={disabled}
          placeholder="Ex. 50"
          className={fieldClass}
        />
      </label>
      <label className={`${labelClass} w-28 shrink-0`}>
        Unité
        <select
          value={unit}
          onChange={(event) => onUnit(event.target.value)}
          disabled={disabled}
          className={fieldClass}
        >
          <option value="">—</option>
          {CONTENT_UNITS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Information neutre au-dessus des champs. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-line bg-surface px-3 py-2 text-[13px] text-fg-muted">
      {children}
    </p>
  );
}
