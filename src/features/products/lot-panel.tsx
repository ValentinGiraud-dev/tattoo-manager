import { useCallback, useEffect, useState } from "react";
import { ArchiveBanner } from "../../components/archive-controls";
import { btnGhost, btnPrimary } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import { formatIsoDate, formatTimestamp } from "../../lib/format";
import {
  useProductsStore,
  type LotSessionItem,
  type LotSummary,
  type ProductSheet,
  type StockMovement,
  type UnitView,
} from "../../stores/products-store";
import { toast } from "../../stores/toast-store";
import { useUIStore } from "../../stores/ui-store";
import { AuditHistory } from "../journal/audit-history";
import { LotHistory } from "./lot-history";
import { contentLabel, stockLabel } from "./lot-labels";
import { LotPieces } from "./lot-pieces";
import { LotSessions } from "./lot-sessions";
import { LotSheetLink } from "./lot-sheet-link";
import { StockActions } from "./movement-form";

const NO_SHEET = "__aucune__";

/**
 * Contenu d'un lot, partagé par la page et la fenêtre de la fiche produit.
 * `dialog` masque « Ouvrir la fiche » : on est déjà sur le produit.
 */
export function LotPanel({
  lot,
  titleId,
  surface,
  onEdit,
  onChange,
  onGone,
  onOpenSheet,
  onCreateSheet,
}: {
  lot: LotSummary;
  titleId?: string;
  surface: "page" | "dialog";
  onEdit: () => void;
  onChange: (lot: LotSummary) => void;
  /** Après suppression ou archivage. */
  onGone: () => void;
  onOpenSheet?: (sheetId: string) => void;
  onCreateSheet: (lot: LotSummary) => void;
}) {
  const {
    listSessions,
    listUnits,
    listMovements,
    openUnit,
    exitUnit,
    undoMovement,
    get,
    listAllSheets,
    setLotSheet,
    previewLotRemoval,
    deleteLot,
    archiveLot,
    restoreLot,
  } = useProductsStore();
  const openSession = useUIStore((state) => state.openSession);
  const confirm = useConfirm();
  const [removal, setRemoval] = useState<"delete" | "archive" | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<LotSessionItem[]>([]);
  const [units, setUnits] = useState<UnitView[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const loading = loadedFor !== lot.id;
  const locked = lot.archivedAt !== null;

  useEffect(() => {
    if (locked) return;
    let cancelled = false;
    previewLotRemoval(lot.id)
      .then((preview) => {
        if (!cancelled) setRemoval(preview.canDelete ? "delete" : "archive");
      })
      .catch(() => {
        if (!cancelled) setRemoval(null);
      });
    return () => {
      cancelled = true;
    };
  }, [locked, lot.id, previewLotRemoval]);

  const fetchLot = useCallback(
    (lotId: string) => Promise.all([listSessions(lotId), listUnits(lotId), listMovements(lotId)]),
    [listSessions, listUnits, listMovements],
  );

  const apply = useCallback(
    ([sessionItems, unitItems, movementItems]: Awaited<ReturnType<typeof fetchLot>>) => {
      setSessions(sessionItems);
      setUnits(unitItems);
      setMovements(movementItems);
    },
    [],
  );

  async function refresh(lotId: string) {
    apply(await fetchLot(lotId));
  }

  useEffect(() => {
    let cancelled = false;
    fetchLot(lot.id)
      .then((data) => {
        if (cancelled) return;
        apply(data);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(String(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoadedFor(lot.id);
      });
    return () => {
      cancelled = true;
    };
  }, [apply, fetchLot, lot.id, lot.updatedAt]);

  async function run(action: () => Promise<void>): Promise<boolean> {
    setError(null);
    setBusy(true);
    try {
      await action();
      const next = await get(lot.id);
      onChange(next);
      await refresh(next.id);
      return true;
    } catch (actionError) {
      setError(String(actionError));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeOrArchive() {
    setError(null);
    let preview;
    try {
      preview = await previewLotRemoval(lot.id);
    } catch (previewError) {
      setError(String(previewError));
      return;
    }
    if (preview.canDelete) {
      const ok = await confirm({
        title: "Supprimer ce lot ?",
        details: [`${lot.name} · lot ${lot.lotNumber}`],
        body: "Le lot, ses pièces et les entrées de stock d'ouverture seront supprimés. Cette action est irréversible.",
        confirmLabel: "Supprimer le lot",
        tone: "danger",
      });
      if (!ok) return;
      setBusy(true);
      try {
        await deleteLot(lot.id);
        toast.success("Lot supprimé");
        onGone();
      } catch (deleteError) {
        setError(String(deleteError));
        setBusy(false);
      }
      return;
    }
    const ok = await confirm({
      title: "Archiver ce lot ?",
      details: [`${lot.name} · lot ${lot.lotNumber}`, `${lot.stock} en stock`],
      body: "Il quitte le stock, les alertes et le sélecteur des séances. La quantité reste inscrite sur le lot. Ses séances restent dans l'historique, avec la mention « lot archivé ».",
      confirmLabel: "Archiver le lot",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await archiveLot(lot.id);
      toast.success("Lot archivé");
      onGone();
    } catch (archiveError) {
      setError(String(archiveError));
      setBusy(false);
    }
  }

  async function unarchive() {
    const ok = await confirm({
      title: "Désarchiver ce lot ?",
      body: "Il revient dans le stock et le sélecteur des séances.",
      confirmLabel: "Désarchiver",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await restoreLot(lot.id);
      toast.success("Lot désarchivé");
      onChange(await get(lot.id));
    } catch (restoreError) {
      setError(String(restoreError));
    } finally {
      setBusy(false);
    }
  }

  async function chooseSheet() {
    setError(null);
    let sheets: ProductSheet[];
    try {
      sheets = (await listAllSheets()).filter((sheet) => sheet.singleUse === lot.singleUse);
    } catch (loadError) {
      setError(String(loadError));
      return;
    }
    const choices: { value: string; label: string; description?: string }[] = sheets
      .filter((sheet) => sheet.id !== lot.productId)
      .map((sheet) => ({
        value: sheet.id,
        label: sheet.displayName,
        description: sheet.categoryPath ?? undefined,
      }));
    if (lot.productId) choices.push({ value: NO_SHEET, label: "Aucune fiche (détacher le lot)" });
    if (choices.length === 0) {
      setError(
        `Aucune fiche produit en ${lot.singleUse ? "usage unique" : "usage multiple"} : crée-la d'abord.`,
      );
      return;
    }
    const result = await confirm({
      title: lot.productId ? "Changer la fiche de ce lot ?" : "Rattacher ce lot à une fiche ?",
      details: [`${lot.name} · lot ${lot.lotNumber}`],
      body: "Le nom, le numéro et la péremption du lot ne changent pas. Il est rangé dans la catégorie de la fiche choisie.",
      choices,
      confirmLabel: lot.productId ? "Changer de fiche" : "Rattacher le lot",
      cancelLabel: "Annuler",
    });
    if (!result?.choice) return;
    const sheetId = result.choice === NO_SHEET ? null : result.choice;
    setBusy(true);
    try {
      const saved = await setLotSheet(lot.id, sheetId);
      onChange(saved);
      toast.success(sheetId ? "Lot rattaché à la fiche" : "Lot détaché de sa fiche");
    } catch (attachError) {
      setError(String(attachError));
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string | null][] = [
    ["Lot", lot.lotNumber],
    ["Catégorie", lot.categoryPath ?? "Sans catégorie"],
    ["Type", lot.singleUse ? "Usage unique" : "Usage multiple"],
    ["Stock", stockLabel(lot)],
    ...(!lot.singleUse
      ? [
          ["Contenance", contentLabel(lot.contentAmount, lot.contentUnit)] as [
            string,
            string | null,
          ],
        ]
      : []),
    ["Expiration", formatIsoDate(lot.expirationDate)],
    ["Fabrication", lot.creationDate ? formatIsoDate(lot.creationDate) : null],
    ["Après ouverture", lot.afterOpeningMonths != null ? `${lot.afterOpeningMonths} mois` : null],
    ["URL", lot.productUrl],
    ["Créé le", formatTimestamp(lot.createdAt)],
    ["Modifié le", formatTimestamp(lot.updatedAt)],
  ];

  return (
    <div className="flex flex-col gap-5">
      {locked && (
        <ArchiveBanner>
          Lot archivé. Il est en lecture seule et absent du stock. Désarchive-le pour le modifier.
        </ArchiveBanner>
      )}
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[12px] text-fg-faint">
            {lot.singleUse ? "Usage unique" : "Usage multiple"}
            {lot.expired ? " · Périmé" : ""}
          </p>
          <h1 id={titleId} className="text-[24px] font-medium tracking-tight">
            {lot.name}
          </h1>
          <p className="mt-1 text-[13px] text-fg-muted">
            Lot {lot.lotNumber} · {stockLabel(lot)}
          </p>
        </div>
        {locked ? (
          <button
            type="button"
            onClick={() => void unarchive()}
            disabled={busy}
            className={btnPrimary}
          >
            {busy ? "Désarchivage…" : "Désarchiver"}
          </button>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void removeOrArchive()}
              disabled={busy}
              className={btnGhost}
            >
              <span className="text-danger">
                {busy ? "En cours…" : removal === "delete" ? "Supprimer" : "Archiver"}
              </span>
            </button>
            <button type="button" onClick={onEdit} className={btnPrimary}>
              Modifier
            </button>
          </div>
        )}
      </div>

      {lot.expired && (
        <p className="rounded-md border border-line bg-surface px-3 py-2 text-[13px] text-fg-muted">
          La date de péremption est dépassée. Le lot reste utilisable : rien n&apos;est jeté
          automatiquement.
        </p>
      )}

      <LotSheetLink
        lot={lot}
        locked={locked}
        busy={busy}
        showOpen={surface === "page"}
        onOpen={
          onOpenSheet && lot.productId ? () => onOpenSheet(lot.productId as string) : undefined
        }
        onChange={() => void chooseSheet()}
        onCreate={() => onCreateSheet(lot)}
      />

      <dl className="grid gap-3 rounded-lg border border-line bg-surface p-4">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[9rem_1fr] gap-3 text-[13.5px]">
            <dt className="text-fg-faint">{label}</dt>
            <dd className="break-all whitespace-pre-wrap text-fg">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>

      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-[13px] text-fg-muted">Chargement…</p>
      ) : (
        <>
          {!lot.singleUse && (
            <LotPieces
              lot={lot}
              units={units}
              locked={locked}
              busy={busy}
              onOpen={(unitId, date) =>
                run(async () => {
                  await openUnit(unitId, date);
                  toast.success("Ouverture enregistrée");
                })
              }
              onExit={(unitId, type) =>
                run(async () => {
                  await exitUnit(unitId, type);
                  toast.success("Pièce sortie du stock");
                })
              }
              onRestock={(movementId) =>
                run(async () => {
                  await undoMovement(movementId);
                  toast.success("Pièce remise en stock");
                })
              }
            />
          )}

          {lot.singleUse && !locked && (
            <StockActions
              lot={lot}
              onSaved={(saved) => {
                onChange(saved);
                void refresh(saved.id).catch((refreshError: unknown) =>
                  setError(String(refreshError)),
                );
              }}
            />
          )}

          <LotHistory
            lot={lot}
            movements={movements}
            locked={locked}
            busy={busy}
            onUndo={(movementId) =>
              run(async () => {
                await undoMovement(movementId);
                toast.success("Entrée annulée");
              })
            }
          />

          <LotSessions sessions={sessions} onOpen={openSession} />

          <AuditHistory key={lot.id} target={{ kind: "lot", id: lot.id }} />
        </>
      )}
    </div>
  );
}
