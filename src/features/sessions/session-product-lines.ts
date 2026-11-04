import { formatIsoDate } from "../../lib/format";
import { contentLabel } from "../products/lot-labels";
import { todayIso } from "../../stores/billing-store";
import type { LinkableItem } from "../../stores/products-store";

export function linkKey(item: { unitId: string | null; lotId: string }) {
  return item.unitId ?? item.lotId;
}

/** Date notée à l'ouverture : celle de la séance, ou aujourd'hui si elle est à venir. */
function recordedOpeningDate(sessionDate: string): string {
  const today = todayIso();
  return sessionDate <= today ? sessionDate : today;
}

export function expiryWarning(item: LinkableItem): string {
  return item.openedAt
    ? `Limite d'utilisation dépassée : à utiliser jusqu'au ${formatIsoDate(item.usefulUntil)} (ouverture + durée après ouverture, ou péremption).`
    : `Lot périmé : date de péremption ${formatIsoDate(item.expirationDate)}.`;
}

export function productLines(
  item: LinkableItem,
  quantity: number | null,
  sessionDate: string,
): string[] {
  const content = contentLabel(item.contentAmount, item.contentUnit);
  const head = content
    ? `${item.name} · lot ${item.lotNumber} · ${content}`
    : `${item.name} · lot ${item.lotNumber}`;
  if (item.singleUse) {
    const taken = quantity ?? 0;
    return [
      head,
      `Usage unique · ${taken} retiré${taken > 1 ? "s" : ""} du stock (${item.stock} → ${item.stock - taken})`,
    ];
  }
  if (item.openedAt) {
    return [head, `Usage multiple · pièce ouverte le ${formatIsoDate(item.openedAt)}`];
  }
  return [
    head,
    `Usage multiple · sera notée ouverte le ${formatIsoDate(recordedOpeningDate(sessionDate))}`,
  ];
}

export type PendingLink = { item: LinkableItem; quantity: string };
