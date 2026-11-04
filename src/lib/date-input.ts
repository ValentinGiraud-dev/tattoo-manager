const MONTHS: Record<string, number> = {
  janvier: 1,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Année sur deux chiffres : jusqu'à dix ans après l'année courante → 2000, sinon 1900. */
function expandYear(year: number, currentYear: number): number {
  if (year >= 100) return year;
  const pivot = (currentYear % 100) + 10;
  return (year <= pivot ? 2000 : 1900) + year;
}

function realDate(year: number, month: number, day: number): string | null {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

/**
 * Lit une date tapée. Accepte `04/11/2026`, `4-11-2026`, `2026-11-04`
 * et `4 novembre 2026`. Renvoie `AAAA-MM-JJ`, ou `null` si ce n'est pas une date.
 */
export function parseTypedDate(raw: string, today = new Date()): string | null {
  const text = raw.trim().replace(/\s+/g, " ");
  if (text === "") return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const numeric = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/.exec(text);
  if (numeric) {
    return realDate(
      expandYear(Number(numeric[3]), today.getFullYear()),
      Number(numeric[2]),
      Number(numeric[1]),
    );
  }

  const words = /^(\d{1,2}) ([a-zA-Zàâäéèêëïîôùûüç]+)\.? (\d{4})$/.exec(text);
  if (!words) return null;
  const month = MONTHS[fold(words[2])];
  if (!month) return null;
  return realDate(Number(words[3]), month, Number(words[1]));
}

/** `AAAA-MM-JJ` → `JJ/MM/AAAA`. */
export function formatNumericDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}
