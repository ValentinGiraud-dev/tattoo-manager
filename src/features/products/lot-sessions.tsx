import { ArchiveMention } from "../../components/archive-controls";
import { formatIsoDate } from "../../lib/format";
import { SESSION_STATUS_LABELS } from "../../lib/labels";
import type { LotSessionItem } from "../../stores/products-store";
import type { SessionStatus } from "../../stores/sessions-store";

/** Séances où ce lot ou une de ses pièces a servi. Les liens restent. */
export function LotSessions({
  sessions,
  onOpen,
}: {
  sessions: LotSessionItem[];
  onOpen: (sessionId: string) => void;
}) {
  return (
    <section>
      <h2 className="mb-2 text-[14px] font-medium">Séances liées</h2>
      <p className="mb-3 text-[12.5px] text-fg-muted">
        Traçabilité : chaque lien reste enregistré.
      </p>
      {sessions.length === 0 ? (
        <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-[13px] text-fg-muted">
          Aucune séance pour ce lot.
        </p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-line bg-surface">
          {sessions.map((item, index) => (
            <li
              key={`${item.sessionId}-${item.unitId ?? item.lotId}-${item.createdAt}`}
              className={index > 0 ? "border-t border-line px-4 py-3" : "px-4 py-3"}
            >
              <button
                type="button"
                onClick={() => onOpen(item.sessionId)}
                className="text-left text-[14px] font-medium underline-offset-2 hover:underline"
              >
                {item.clientFirstName} {item.clientLastName}
                {item.clientArchived && <ArchiveMention>client archivé</ArchiveMention>}
                {item.sessionArchived && <ArchiveMention>séance archivée</ArchiveMention>}
              </button>
              <p className="mt-0.5 text-[12.5px] text-fg-muted">
                {formatIsoDate(item.date)}
                {item.bodyArea ? ` · ${item.bodyArea}` : ""}
                {" · "}
                {SESSION_STATUS_LABELS[item.status as SessionStatus] ?? item.status}
                {item.quantity > 0 ? ` · ${item.quantity}` : ""}
                {item.voidReason ? ` · lien annulé : ${item.voidReason}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
