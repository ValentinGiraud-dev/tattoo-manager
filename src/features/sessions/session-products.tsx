import { useEffect, useState } from "react";
import { btnGhost } from "../../components/styles";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { useConfirm } from "../../components/use-confirm";
import { formatIsoDate } from "../../lib/format";
import { lowStockAfterLink } from "../../lib/low-stock";
import {
  useProductsStore,
  type LinkableItem,
  type SessionUsageItem,
} from "../../stores/products-store";
import type { SessionListItem } from "../../stores/sessions-store";
import { useUIStore } from "../../stores/ui-store";
import { toast } from "../../stores/toast-store";
import { expiryWarning, linkKey, productLines, type PendingLink } from "./session-product-lines";
import { LinkedList, PendingList, ProductPicker, UsageHistory } from "./session-product-view";

function clientName(session: SessionListItem) {
  return `${session.clientFirstName} ${session.clientLastName}`;
}

export function SessionProducts({
  session,
  readOnly,
}: {
  session: SessionListItem;
  readOnly?: boolean;
}) {
  const sessionId = session.id;
  const { listSessionUsages, listLinkable, linkToSession, voidUsage } = useProductsStore();
  const openLot = useUIStore((state) => state.openLot);
  const confirm = useConfirm();
  const [linked, setLinked] = useState<SessionUsageItem[]>([]);
  const [linkable, setLinkable] = useState<LinkableItem[]>([]);
  const [pending, setPending] = useState<PendingLink[]>([]);
  const [seenSession, setSeenSession] = useState(sessionId);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loading = loadedFor !== sessionId;
  const [linking, setLinking] = useState(false);

  if (seenSession !== sessionId) {
    setSeenSession(sessionId);
    setPending([]);
    setPickerOpen(false);
    setPickerSearch("");
    setError(null);
  }

  useUnsavedChanges(pending.length > 0);

  const active = linked.filter((item) => !item.voidReason);
  const voided = linked.filter((item) => item.voidReason);
  const pendingKeys = new Set(pending.map((entry) => linkKey(entry.item)));
  const choices = linkable.filter((item) => !pendingKeys.has(linkKey(item)));
  const searching = pickerSearch.trim() !== "";

  async function refreshLinked() {
    setLinked(await listSessionUsages(sessionId));
  }

  async function refreshLinkable(search = pickerSearch) {
    setLinkable(await listLinkable(sessionId, search));
  }

  useEffect(() => {
    let cancelled = false;
    void listSessionUsages(sessionId)
      .then((items) => {
        if (!cancelled) {
          setLinked(items);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(String(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoadedFor(sessionId);
      });
    return () => {
      cancelled = true;
    };
  }, [listSessionUsages, sessionId]);

  useEffect(() => {
    if (!pickerOpen) return;
    let cancelled = false;
    void listLinkable(sessionId, pickerSearch)
      .then((items) => {
        if (!cancelled) setLinkable(items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(String(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [listLinkable, pickerOpen, pickerSearch, sessionId]);

  function addPending(item: LinkableItem) {
    setPending((current) =>
      current.some((entry) => linkKey(entry.item) === linkKey(item))
        ? current
        : [...current, { item, quantity: "1" }],
    );
    setError(null);
  }

  async function validate() {
    const ready: { item: LinkableItem; quantity: number | null }[] = [];
    for (const entry of pending) {
      if (!entry.item.singleUse) {
        ready.push({ item: entry.item, quantity: null });
        continue;
      }
      const quantity = Number(entry.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError("La quantité consommée doit être un nombre positif");
        return;
      }
      if (quantity > entry.item.stock) {
        setError(
          `Stock insuffisant pour ${entry.item.name} : ${entry.item.stock} restant${entry.item.stock > 1 ? "s" : ""}`,
        );
        return;
      }
      ready.push({ item: entry.item, quantity });
    }

    const expired = ready.some(({ item }) => item.expired);
    const warning =
      ready
        .flatMap(({ item, quantity }) => {
          const notes = [
            item.expired ? expiryWarning(item) : null,
            lowStockAfterLink(item, quantity),
          ].filter((note): note is string => note !== null);
          return notes.length > 0 ? [`${item.name} : ${notes.join(" ")}`] : [];
        })
        .join(" ") || undefined;

    const ok = await confirm({
      title: "Valider ces produits pour la séance ?",
      details: [
        ...ready.flatMap(({ item, quantity }) => productLines(item, quantity, session.date)),
        `Séance : ${clientName(session)} · ${formatIsoDate(session.date)}`,
      ],
      body: "Ces liens resteront dans l'historique de traçabilité. Tu pourras encore en ajouter ou en retirer ensuite.",
      warning,
      confirmLabel: expired ? "Lier quand même" : "Valider les produits",
      cancelLabel: "Retour",
      tone: expired ? "danger" : "default",
    });
    if (!ok) return;

    setLinking(true);
    setError(null);
    const done = new Set<string>();
    try {
      for (const { item, quantity } of ready) {
        await linkToSession({
          sessionId,
          lotId: item.singleUse ? item.lotId : null,
          unitId: item.unitId,
          quantity,
        });
        done.add(linkKey(item));
      }
      toast.success(
        ready.length > 1 ? "Produits liés à la séance" : `${ready[0].item.name} lié à la séance`,
      );
    } catch (linkError) {
      setError(String(linkError));
    } finally {
      setPending((current) => current.filter((entry) => !done.has(linkKey(entry.item))));
      setLinking(false);
    }
    try {
      await refreshLinked();
      if (pickerOpen) await refreshLinkable();
    } catch (refreshError) {
      setError(String(refreshError));
    }
  }

  async function removeLinked(item: SessionUsageItem) {
    const result = await confirm({
      title: "Retirer ce produit de la séance ?",
      details: [
        `${item.name} · lot ${item.lotNumber}`,
        item.singleUse
          ? `Usage unique · ${item.quantity} remis en stock`
          : "Usage multiple · le stock ne change pas",
        `Séance : ${clientName(session)} · ${formatIsoDate(session.date)}`,
      ],
      body: "Le lien reste dans l'historique, avec le motif. Ce lot ou cette pièce ne pourra pas être relié à cette séance : il faudra en choisir un autre.",
      reason: {
        label: "Motif",
        required: true,
        placeholder: "Ex. mauvais lot sélectionné",
      },
      confirmLabel: "Retirer",
      cancelLabel: "Garder",
      tone: "danger",
    });
    if (!result?.reason) return;
    setLinking(true);
    setError(null);
    try {
      await voidUsage(item.id, result.reason);
      toast.success("Produit retiré de la séance");
      await refreshLinked();
      if (pickerOpen) await refreshLinkable();
    } catch (voidError) {
      setError(String(voidError));
    } finally {
      setLinking(false);
    }
  }

  return (
    <section id="session-usages" className="scroll-mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-medium">Produits utilisés</h2>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Ajoute les produits, puis valide-les. Tu pourras encore en ajouter ou en retirer
            ensuite.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen((open) => !open)}
          className={btnGhost}
          hidden={readOnly}
        >
          {pickerOpen ? "Fermer" : "Ajouter un produit"}
        </button>
      </div>

      {error && <p className="mb-2 text-[13px] text-danger">{error}</p>}

      {pickerOpen && (
        <ProductPicker
          choices={choices}
          searching={searching}
          search={pickerSearch}
          busy={linking}
          onSearch={setPickerSearch}
          onAdd={addPending}
        />
      )}

      {loading ? (
        <p className="text-[13px] text-fg-muted">Chargement…</p>
      ) : (
        <div className="flex flex-col gap-3">
          {pending.length > 0 && (
            <PendingList
              pending={pending}
              sessionDate={session.date}
              busy={linking}
              onQuantity={(key, quantity) =>
                setPending((current) =>
                  current.map((row) => (linkKey(row.item) === key ? { ...row, quantity } : row)),
                )
              }
              onRemove={(key) =>
                setPending((current) => current.filter((row) => linkKey(row.item) !== key))
              }
              onValidate={() => void validate()}
            />
          )}

          {active.length === 0 && pending.length === 0 ? (
            <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-[13px] text-fg-muted">
              Aucun produit lié à cette séance.
            </p>
          ) : (
            active.length > 0 && (
              <LinkedList
                items={active}
                readOnly={readOnly}
                busy={linking}
                onOpen={openLot}
                onRemove={(item) => void removeLinked(item)}
              />
            )
          )}

          {voided.length > 0 && <UsageHistory items={voided} onOpen={openLot} />}
        </div>
      )}
    </section>
  );
}
