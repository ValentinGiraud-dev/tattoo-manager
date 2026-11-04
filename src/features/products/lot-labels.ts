import type { LotSummary } from "../../stores/products-store";

export const emptyToNull = (value: string) => (value.trim() === "" ? null : value.trim());

export const CONTENT_UNITS = [
  { value: "ML", label: "ml" },
  { value: "CL", label: "cl" },
  { value: "L", label: "L" },
  { value: "G", label: "g" },
  { value: "KG", label: "kg" },
] as const;

/** « 50 cl ». `null` si le nombre ou l'unité manque. */
export function contentLabel(amount: number | null, unit: string | null): string | null {
  if (amount == null || unit == null) return null;
  const found = CONTENT_UNITS.find((item) => item.value === unit);
  if (!found) return null;
  return `${amount} ${found.label}`;
}

/** Nombre et unité ensemble, ou les deux vides. Sinon le message à afficher. */
export function parseContent(
  amount: string,
  unit: string,
): { amount: number | null; unit: string | null } | string {
  const trimmed = amount.trim();
  const hasAmount = trimmed !== "";
  const hasUnit = unit !== "";
  if (!hasAmount && !hasUnit) return { amount: null, unit: null };
  if (!hasAmount || !hasUnit) {
    return "Indique la contenance et son unité, ou laisse les deux vides";
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 100_000) {
    return "La contenance doit être un nombre entre 1 et 100 000";
  }
  return { amount: value, unit };
}

export const MOVEMENT_LABELS: Record<string, string> = {
  PURCHASE: "Réception",
  CONSUMPTION: "Consommation",
  LOSS: "Perte",
  EXPIRATION: "Péremption",
  RETURN: "Retour",
  ADJUSTMENT: "Ajustement",
};

export const MOVEMENT_ARTICLE: Record<string, string> = {
  LOSS: "cette perte",
  EXPIRATION: "cette péremption",
  RETURN: "ce retour",
  ADJUSTMENT: "cet ajustement",
};

export type ExitChoice = { value: string; label: string; description: string };

/** Sortie d'une pièce déjà ouverte. */
export const OPENED_EXIT_CHOICES: ExitChoice[] = [
  { value: "CONSUMPTION", label: "Terminée", description: "La pièce est vide." },
  { value: "LOSS", label: "Perdue", description: "Elle n'est plus là." },
  { value: "EXPIRATION", label: "Périmée", description: "Sa date ou son délai est dépassé." },
  { value: "RETURN", label: "Renvoyée", description: "Retour au fournisseur." },
];

/** Une pièce encore scellée ne se marque pas terminée. */
export const SEALED_EXIT_CHOICES: ExitChoice[] = OPENED_EXIT_CHOICES.filter(
  (choice) => choice.value !== "CONSUMPTION",
);

export const EXIT_LABELS: Record<string, string> = {
  CONSUMPTION: "Terminé",
  LOSS: "Perdu",
  EXPIRATION: "Périmé",
  RETURN: "Renvoyé",
};

type Piece = { inStock: boolean; openedAt: string | null };

/** Ouvertes, scellées, sorties, dans l'ordre d'origine de chaque groupe. */
export function groupPieces<T extends Piece>(
  units: readonly T[],
): {
  opened: T[];
  sealed: T[];
  exited: T[];
} {
  const opened: T[] = [];
  const sealed: T[] = [];
  const exited: T[] = [];
  for (const unit of units) {
    if (!unit.inStock) exited.push(unit);
    else if (unit.openedAt) opened.push(unit);
    else sealed.push(unit);
  }
  return { opened, sealed, exited };
}

/** « 3 en stock · 1 ouverte · 2 scellées ». */
export function pieceSummary(opened: number, sealed: number): string {
  const stock = opened + sealed;
  return `${stock} en stock · ${opened} ouverte${opened > 1 ? "s" : ""} · ${sealed} scellée${sealed > 1 ? "s" : ""}`;
}

export function stockLabel(lot: LotSummary): string {
  if (lot.singleUse) {
    if (lot.movementCount === 0) return "Stock non renseigné";
    return `${lot.stock} restant${lot.stock > 1 ? "s" : ""}`;
  }
  const sealed = `${lot.sealedCount} scellé${lot.sealedCount > 1 ? "s" : ""}`;
  const opened = `${lot.openedCount} ouvert${lot.openedCount > 1 ? "s" : ""}`;
  return `${lot.stock} en stock · ${sealed} · ${opened}`;
}
