import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { btnGhost } from "../../components/styles";
import { useConfirm } from "../../components/use-confirm";
import type { LotSummary } from "../../stores/products-store";
import { EditLotForm } from "./lot-edit-form";
import { LotPanel } from "./lot-panel";

const FOCUSABLE =
  "button:not([disabled]), textarea, input, select, summary, a[href], [tabindex]:not([tabindex='-1'])";

/** Lot ouvert par-dessus la fiche produit. Le retour vers un autre écran reste la page lot. */
export function LotDialog({
  lot,
  onClose,
  onChange,
  onCreateSheet,
}: {
  lot: LotSummary;
  onClose: () => void;
  onChange: (lot: LotSummary) => void;
  onCreateSheet: (lot: LotSummary) => void;
}) {
  const confirm = useConfirm();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [editDirty, setEditDirty] = useState(false);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  async function requestClose() {
    if (editing && editDirty) {
      const ok = await confirm({
        title: "Abandonner les modifications ?",
        body: "Ce que tu as saisi dans ce formulaire ne sera pas enregistré.",
        confirmLabel: "Abandonner",
        cancelLabel: "Continuer la saisie",
        tone: "danger",
      });
      if (!ok) return;
    }
    onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      void requestClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-center bg-black/50 p-6 motion-safe:animate-[confirm-fade_var(--t-fast)_var(--ease-out)]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) void requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="max-h-[calc(100vh-3rem)] w-full max-w-xl overflow-y-auto rounded-lg border border-line-strong bg-surface p-6 shadow-2xl outline-none motion-safe:animate-[confirm-pop_var(--t-base)_var(--ease-out)]"
      >
        <div className="mb-4 flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={() => void requestClose()}
            className={btnGhost}
          >
            Fermer
          </button>
        </div>
        {editing ? (
          <EditLotForm
            lot={lot}
            layout="embedded"
            titleId={titleId}
            onDirtyChange={setEditDirty}
            onDone={(saved) => {
              setEditing(false);
              setEditDirty(false);
              if (saved) onChange(saved);
              closeRef.current?.focus();
            }}
          />
        ) : (
          <LotPanel
            lot={lot}
            titleId={titleId}
            surface="dialog"
            onEdit={() => setEditing(true)}
            onChange={onChange}
            onGone={onClose}
            onCreateSheet={onCreateSheet}
          />
        )}
      </div>
    </div>
  );
}
