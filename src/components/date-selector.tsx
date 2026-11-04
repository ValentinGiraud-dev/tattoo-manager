import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { formatNumericDate, parseTypedDate } from "../lib/date-input";

const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"] as const;

const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

type DateSelectorProps = {
  name?: string;
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (value: string | null) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  /** Année min / max (défaut : 1920 → année courante) */
  minYear?: number;
  maxYear?: number;
  /** Bornes exactes `AAAA-MM-JJ`, en plus des années. */
  minDate?: string;
  maxDate?: string;
};

function parseIso(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfMonth(year: number, month: number): Date {
  return new Date(year, month, 1);
}

/** Lundi = 0 … Dimanche = 6 */
function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function clampYear(year: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, year));
}

type PanelBox = { top: number; left: number; width: number; maxHeight?: number };

/** Place le calendrier sous le champ, ou au-dessus s'il n'y a pas la place. */
function panelBox(
  anchor: DOMRect,
  panelHeight: number,
  viewport: { width: number; height: number },
): PanelBox {
  const gap = 8;
  const width = Math.min(320, viewport.width - gap * 2);
  const height = Math.min(panelHeight, viewport.height - gap * 2);
  const spaceBelow = viewport.height - anchor.bottom - gap;
  const spaceAbove = anchor.top - gap;
  const openUp = spaceBelow < height && spaceAbove > spaceBelow;
  const preferred = openUp ? anchor.top - gap - height : anchor.bottom + gap;
  const top = Math.max(gap, Math.min(preferred, viewport.height - height - gap));
  const left = Math.max(gap, Math.min(anchor.left, viewport.width - width - gap));
  return {
    top,
    left,
    width,
    maxHeight: height < panelHeight ? height : undefined,
  };
}

export function DateSelector({
  name,
  value,
  defaultValue = null,
  onChange,
  placeholder = "JJ/MM/AAAA",
  id,
  disabled = false,
  minYear = 1920,
  maxYear = new Date().getFullYear(),
  minDate,
  maxDate,
}: DateSelectorProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isControlled = value !== undefined;
  const [internal, setInternal] = useState<string | null>(defaultValue ?? null);
  const selectedIso = isControlled ? (value ?? null) : internal;
  const selected = useMemo(() => parseIso(selectedIso), [selectedIso]);

  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const formatted = selected ? formatNumericDate(toIso(selected)) : "";
  const shown = focused || error ? draft : formatted;

  function outOfRange(iso: string): string | null {
    const year = Number(iso.slice(0, 4));
    if (year < minYear || year > maxYear) {
      return `Choisis une année entre ${minYear} et ${maxYear}`;
    }
    if (minDate && iso < minDate)
      return `Choisis une date à partir du ${formatNumericDate(minDate)}`;
    if (maxDate && iso > maxDate) return `Choisis une date jusqu'au ${formatNumericDate(maxDate)}`;
    return null;
  }

  function applyValidity(message: string | null) {
    setError(message);
    inputRef.current?.setCustomValidity(message ?? "");
  }
  const initialCursor = selected ?? new Date();
  const [cursorYear, setCursorYear] = useState(() =>
    clampYear(initialCursor.getFullYear(), minYear, maxYear),
  );
  const [cursorMonth, setCursorMonth] = useState(() => initialCursor.getMonth());

  /** Ouvre le calendrier sur le mois de la date choisie (ou du jour). */
  function openPicker() {
    const focus = selected ?? new Date();
    setCursorYear(clampYear(focus.getFullYear(), minYear, maxYear));
    setCursorMonth(focus.getMonth());
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = rootRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;

    function place() {
      const currentAnchor = rootRef.current;
      const currentPanel = panelRef.current;
      if (!currentAnchor || !currentPanel) return;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const width = Math.min(320, viewport.width - 16);
      currentPanel.style.width = `${width}px`;
      const next = panelBox(
        currentAnchor.getBoundingClientRect(),
        currentPanel.scrollHeight,
        viewport,
      );
      currentPanel.style.top = `${next.top}px`;
      currentPanel.style.left = `${next.left}px`;
      currentPanel.style.maxHeight = next.maxHeight === undefined ? "" : `${next.maxHeight}px`;
    }

    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open, cursorMonth, cursorYear]);

  useEffect(() => {
    if (!open) return;
    const trigger = inputRef.current;
    const panel = panelRef.current;
    panel?.focus({ preventScroll: true });

    function onPointerDown(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || panel?.contains(target)) return;
      setOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      const active = document.activeElement;
      if (active === null || active === document.body || panel?.contains(active)) {
        trigger?.focus();
      }
    };
  }, [open]);

  function commit(next: string | null) {
    if (!isControlled) setInternal(next);
    onChange?.(next);
  }

  function selectDay(day: number) {
    const iso = toIso(new Date(cursorYear, cursorMonth, day));
    const problem = outOfRange(iso);
    if (problem) return;
    setDraft(formatNumericDate(iso));
    applyValidity(null);
    commit(iso);
    setOpen(false);
  }

  function onDraftChange(next: string) {
    setDraft(next);
    const trimmed = next.trim();
    if (trimmed === "") {
      applyValidity(null);
      commit(null);
      return;
    }
    const iso = parseTypedDate(trimmed);
    if (!iso) {
      setError(null);
      inputRef.current?.setCustomValidity("Écris la date ainsi : 04/11/2026");
      return;
    }
    const problem = outOfRange(iso);
    if (problem) {
      applyValidity(problem);
      return;
    }
    applyValidity(null);
    commit(iso);
  }

  function onDraftBlur(event: FocusEvent<HTMLInputElement>) {
    const trimmed = event.currentTarget.value.trim();
    setFocused(false);
    setDraft(trimmed);
    if (trimmed === "") {
      applyValidity(null);
      commit(null);
      return;
    }
    const iso = parseTypedDate(trimmed);
    if (!iso) {
      applyValidity("Écris la date ainsi : 04/11/2026");
      return;
    }
    const problem = outOfRange(iso);
    if (problem) {
      applyValidity(problem);
      return;
    }
    setDraft(formatNumericDate(iso));
    applyValidity(null);
    commit(iso);
  }

  function shiftMonth(delta: number) {
    const date = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(clampYear(date.getFullYear(), minYear, maxYear));
    setCursorMonth(date.getMonth());
  }

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = maxYear; y >= minYear; y -= 1) list.push(y);
    return list;
  }, [minYear, maxYear]);

  const cells = useMemo(() => {
    const first = startOfMonth(cursorYear, cursorMonth);
    const offset = mondayIndex(first);
    const total = daysInMonth(cursorYear, cursorMonth);
    const today = new Date();
    const items: {
      day: number | null;
      iso: string | null;
      isToday: boolean;
      isSelected: boolean;
    }[] = [];

    for (let i = 0; i < offset; i += 1) {
      items.push({ day: null, iso: null, isToday: false, isSelected: false });
    }
    for (let day = 1; day <= total; day += 1) {
      const date = new Date(cursorYear, cursorMonth, day);
      items.push({
        day,
        iso: toIso(date),
        isToday: sameDay(date, today),
        isSelected: selected ? sameDay(date, selected) : false,
      });
    }
    while (items.length % 7 !== 0) {
      items.push({ day: null, iso: null, isToday: false, isSelected: false });
    }
    return items;
  }, [cursorYear, cursorMonth, selected]);

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && event.altKey) {
      event.preventDefault();
      openPicker();
    }
  }

  return (
    <div ref={rootRef} className="relative mt-1.5">
      {name ? <input type="hidden" name={name} value={selectedIso ?? ""} /> : null}

      <div className="flex gap-2">
        <input
          ref={inputRef}
          id={fieldId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={placeholder}
          value={shown}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : undefined}
          onFocus={() => {
            setFocused(true);
            if (!error) setDraft(formatted);
          }}
          onChange={(event) => onDraftChange(event.target.value)}
          onBlur={onDraftBlur}
          onKeyDown={onInputKeyDown}
          className={`min-w-0 flex-1 rounded-md border bg-bg px-3 py-2 text-[14px] text-fg transition-colors outline-none placeholder:text-fg-faint focus:border-accent disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-fg-muted ${
            error ? "border-danger" : "border-line-strong"
          }`}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label="Ouvrir le calendrier"
          aria-haspopup="dialog"
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => (open ? setOpen(false) : openPicker())}
          className="grid w-10 shrink-0 place-items-center rounded-md border border-line-strong bg-bg text-fg-muted outline-none hover:border-accent hover:text-fg focus-visible:border-accent disabled:opacity-45"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect
              x="2"
              y="3"
              width="12"
              height="11"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path d="M2 6.5h12" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M5 1.5v3M11 1.5v3"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {selected && !disabled ? (
          <button
            type="button"
            aria-label="Effacer la date"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setDraft("");
              applyValidity(null);
              commit(null);
            }}
            className="rounded-md border border-line-strong px-3 text-[12.5px] text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg active:scale-[0.97]"
          >
            Effacer
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={`${fieldId}-error`} role="alert" className="mt-1.5 text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}

      {/* Portail : la liste des pièces coupe ce qui dépasse (overflow-hidden). */}
      {open
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Choisir une date"
              tabIndex={-1}
              className="fixed z-[60] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-line-strong bg-surface p-3 shadow-[0_20px_50px_-28px_rgba(0,0,0,.55)] outline-none"
            >
              <div className="mb-3 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Mois précédent"
                  onClick={() => shiftMonth(-1)}
                  className="grid size-8 place-items-center rounded-md text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg active:scale-[0.97]"
                >
                  ‹
                </button>

                <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
                  <label className="sr-only" htmlFor={`${fieldId}-month`}>
                    Mois
                  </label>
                  <select
                    id={`${fieldId}-month`}
                    value={cursorMonth}
                    onChange={(event) => setCursorMonth(Number(event.target.value))}
                    className="max-w-[9.5rem] rounded-md border border-line bg-bg px-2 py-1.5 text-[13px] text-fg outline-none focus:border-accent"
                  >
                    {MONTHS.map((label, index) => (
                      <option key={label} value={index}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <label className="sr-only" htmlFor={`${fieldId}-year`}>
                    Année
                  </label>
                  <select
                    id={`${fieldId}-year`}
                    value={cursorYear}
                    onChange={(event) => setCursorYear(Number(event.target.value))}
                    className="rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-[13px] text-fg outline-none focus:border-accent"
                  >
                    {years.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  aria-label="Mois suivant"
                  onClick={() => shiftMonth(1)}
                  className="grid size-8 place-items-center rounded-md text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg active:scale-[0.97]"
                >
                  ›
                </button>
              </div>

              <div className="mb-1 grid grid-cols-7 gap-0.5">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="grid h-8 place-items-center text-[11px] font-medium tracking-wide text-fg-faint uppercase"
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-0.5">
                {cells.map((cell, index) =>
                  cell.day === null ? (
                    <div key={`empty-${index}`} className="h-9" />
                  ) : (
                    <button
                      key={cell.iso}
                      type="button"
                      disabled={outOfRange(cell.iso!) !== null}
                      onClick={() => selectDay(cell.day!)}
                      className={[
                        "grid h-9 place-items-center rounded-md text-[13px] transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:text-fg-faint disabled:opacity-40 disabled:active:scale-100",
                        cell.isSelected
                          ? "bg-accent font-medium text-accent-fg"
                          : cell.isToday
                            ? "bg-surface-2 font-medium text-fg"
                            : "text-fg hover:bg-surface-2 disabled:hover:bg-transparent",
                      ].join(" ")}
                    >
                      {cell.day}
                    </button>
                  ),
                )}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-[12.5px] text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
                  onClick={() => {
                    const today = new Date();
                    const year = clampYear(today.getFullYear(), minYear, maxYear);
                    setCursorYear(year);
                    setCursorMonth(today.getMonth());
                    const iso = toIso(today);
                    if (year === today.getFullYear() && outOfRange(iso) === null) {
                      setDraft(formatNumericDate(iso));
                      applyValidity(null);
                      commit(iso);
                      setOpen(false);
                    }
                  }}
                >
                  Aujourd’hui
                </button>
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-[12.5px] text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
                  onClick={() => {
                    setDraft("");
                    applyValidity(null);
                    commit(null);
                    setOpen(false);
                  }}
                >
                  Effacer
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
