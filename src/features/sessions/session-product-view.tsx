import { btnGhost, btnPrimary, fieldClass } from "../../components/styles";
import { ArchiveMention } from "../../components/archive-controls";
import { formatIsoDate, formatTimestamp } from "../../lib/format";
import { contentLabel } from "../products/lot-labels";
import type { LinkableItem, SessionUsageItem } from "../../stores/products-store";
import { linkKey, productLines, type PendingLink } from "./session-product-lines";

function categoryGroups(items: LinkableItem[]) {
  const groups = new Map<string, LinkableItem[]>();
  for (const item of items) {
    const path = item.categoryPath ?? "";
    const list = groups.get(path) ?? [];
    list.push(item);
    groups.set(path, list);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => {
      if (left === "") return 1;
      if (right === "") return -1;
      return left.localeCompare(right, "fr");
    })
    .map(([path, groupItems]) => ({
      key: path || "none",
      label: path || "Sans catégorie",
      items: groupItems,
    }));
}

export function ProductPicker({
  choices,
  searching,
  search,
  busy,
  onSearch,
  onAdd,
}: {
  choices: LinkableItem[];
  searching: boolean;
  search: string;
  busy: boolean;
  onSearch: (value: string) => void;
  onAdd: (item: LinkableItem) => void;
}) {
  return (
    <div className="mb-3 rounded-lg border border-line bg-surface p-3">
      <input
        type="search"
        placeholder="Rechercher un lot…"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        className={fieldClass}
      />
      {choices.length === 0 ? (
        <p className="mt-3 text-center text-[13px] text-fg-muted">
          Aucun produit disponible à lier.
        </p>
      ) : (
        <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
          {categoryGroups(choices).map((group) => (
            <details
              key={`${group.key}-${searching ? "search" : "browse"}`}
              className="rounded-md border border-line"
              {...(searching ? { open: true } : {})}
            >
              <summary className="cursor-pointer px-3 py-2 text-[13px] font-medium">
                {group.label}
              </summary>
              <ul>
                {group.items.map((item) => (
                  <li
                    key={linkKey(item)}
                    className="flex items-center gap-2 border-t border-line px-3 py-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{item.name}</span>
                      <span className="block truncate text-[12px] text-fg-muted">
                        Lot {item.lotNumber}
                        {contentLabel(item.contentAmount, item.contentUnit)
                          ? ` · ${contentLabel(item.contentAmount, item.contentUnit)}`
                          : ""}
                        {" · "}
                        {item.singleUse
                          ? `${item.stock} restant${item.stock > 1 ? "s" : ""}`
                          : item.openedAt
                            ? "Ouvert"
                            : "Sera ouverte à la validation"}
                        {item.expired ? " · Périmé" : ""}
                      </span>
                      {item.lowStock && (
                        <span className="block text-[12px] text-warning">
                          <span aria-hidden="true">⚠︎ </span>
                          Stock bas : {item.productStock} restant
                          {(item.productStock ?? 0) > 1 ? "s" : ""} pour ce produit
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAdd(item)}
                      className={btnPrimary}
                    >
                      Ajouter
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export function PendingList({
  pending,
  sessionDate,
  busy,
  onQuantity,
  onRemove,
  onValidate,
}: {
  pending: PendingLink[];
  sessionDate: string;
  busy: boolean;
  onQuantity: (key: string, quantity: string) => void;
  onRemove: (key: string) => void;
  onValidate: () => void;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h3 className="text-[13.5px] font-medium">À valider</h3>
        <button type="button" disabled={busy} onClick={onValidate} className={btnPrimary}>
          Valider les produits
        </button>
      </div>
      <ul>
        {pending.map((entry) => (
          <li
            key={linkKey(entry.item)}
            className="flex items-center gap-2 border-t border-line px-4 py-3"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{entry.item.name}</span>
              <span className="block truncate text-[12.5px] text-fg-muted">
                {
                  productLines(
                    entry.item,
                    entry.item.singleUse && Number.isInteger(Number(entry.quantity))
                      ? Number(entry.quantity)
                      : null,
                    sessionDate,
                  )[1]
                }
              </span>
            </span>
            {entry.item.singleUse && (
              <input
                type="number"
                min={1}
                step={1}
                aria-label={`Quantité pour ${entry.item.name}`}
                value={entry.quantity}
                onChange={(event) => onQuantity(linkKey(entry.item), event.target.value)}
                className="w-16 rounded-md border border-line-strong bg-bg px-2 py-1 text-[13px] text-fg"
              />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemove(linkKey(entry.item))}
              className={btnGhost}
            >
              Retirer
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LinkedList({
  items,
  readOnly,
  busy,
  onOpen,
  onRemove,
}: {
  items: SessionUsageItem[];
  readOnly?: boolean;
  busy: boolean;
  onOpen: (lotId: string) => void;
  onRemove: (item: SessionUsageItem) => void;
}) {
  return (
    <ul className="overflow-hidden rounded-lg border border-line bg-surface">
      {items.map((item, index) => (
        <li key={item.id} className={index > 0 ? "border-t border-line px-4 py-3" : "px-4 py-3"}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onOpen(item.lotRef)}
                className="text-left text-[14px] font-medium underline-offset-2 hover:underline"
              >
                {item.name}
              </button>
              {item.lotArchived && <ArchiveMention>lot archivé</ArchiveMention>}
              {item.productArchived && <ArchiveMention>fiche archivée</ArchiveMention>}
              <p className="mt-0.5 text-[12.5px] text-fg-muted">
                Lot {item.lotNumber}
                {contentLabel(item.contentAmount, item.contentUnit)
                  ? ` · ${contentLabel(item.contentAmount, item.contentUnit)}`
                  : ""}
                {" · "}
                {item.singleUse
                  ? `Usage unique · ${item.quantity}`
                  : item.openedAt
                    ? "Usage multiple · ouvert"
                    : "Usage multiple · scellé"}
                {" · à utiliser jusqu'au "}
                {formatIsoDate(item.usefulUntil)}
              </p>
              {item.expired && (
                <p className="mt-1 text-[12.5px] text-warning">
                  <span aria-hidden="true">⚠︎ </span>
                  Périmé à la date de la séance.
                </p>
              )}
            </div>
            {!readOnly && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(item)}
                className={btnGhost}
              >
                Retirer
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function UsageHistory({
  items,
  onOpen,
}: {
  items: SessionUsageItem[];
  onOpen: (lotId: string) => void;
}) {
  return (
    <details className="text-[13px] text-fg-muted">
      <summary className="cursor-pointer">Historique ({items.length})</summary>
      <ul className="mt-2 overflow-hidden rounded-lg border border-line bg-surface">
        {items.map((item, index) => (
          <li key={item.id} className={index > 0 ? "border-t border-line px-4 py-3" : "px-4 py-3"}>
            <button
              type="button"
              onClick={() => onOpen(item.lotRef)}
              className="text-left text-[13.5px] text-fg-muted underline-offset-2 hover:underline"
            >
              {item.name}
            </button>
            <p className="mt-0.5 text-[12.5px]">
              Lot {item.lotNumber}
              {" · retiré"}
              {item.voidedAt ? ` le ${formatTimestamp(item.voidedAt)}` : ""}
              {item.voidReason ? ` · ${item.voidReason}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
