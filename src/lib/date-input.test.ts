import { describe, expect, it } from "vitest";
import { formatNumericDate, parseTypedDate } from "./date-input";

const today = new Date(2026, 10, 4);

describe("parseTypedDate", () => {
  it("lit le jour, le mois puis l'année", () => {
    expect(parseTypedDate("04/11/2026", today)).toBe("2026-11-04");
    expect(parseTypedDate("4-11-2026", today)).toBe("2026-11-04");
    expect(parseTypedDate("4.11.2026", today)).toBe("2026-11-04");
  });

  it("lit une date ISO et un mois en lettres", () => {
    expect(parseTypedDate("2026-11-04", today)).toBe("2026-11-04");
    expect(parseTypedDate("4 novembre 2026", today)).toBe("2026-11-04");
    expect(parseTypedDate("4 février 1990", today)).toBe("1990-02-04");
  });

  it("complète une année sur deux chiffres", () => {
    expect(parseTypedDate("04/11/26", today)).toBe("2026-11-04");
    expect(parseTypedDate("15/03/90", today)).toBe("1990-03-15");
  });

  it("refuse une date impossible ou incomplète", () => {
    expect(parseTypedDate("", today)).toBeNull();
    expect(parseTypedDate("31/02/2026", today)).toBeNull();
    expect(parseTypedDate("04/11", today)).toBeNull();
    expect(parseTypedDate("demain", today)).toBeNull();
  });
});

describe("formatNumericDate", () => {
  it("affiche le jour devant", () => {
    expect(formatNumericDate("2026-11-04")).toBe("04/11/2026");
  });
});
