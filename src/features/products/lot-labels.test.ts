import { describe, expect, it } from "vitest";
import { contentLabel, groupPieces, parseContent, pieceSummary } from "./lot-labels";

describe("groupPieces", () => {
  it("range les pièces ouvertes, scellées et sorties sans mélanger l'ordre", () => {
    const units = [
      { id: "a", inStock: true, openedAt: null },
      { id: "b", inStock: false, openedAt: "2026-01-01" },
      { id: "c", inStock: true, openedAt: "2026-02-01" },
      { id: "d", inStock: true, openedAt: null },
    ];
    const groups = groupPieces(units);
    expect(groups.sealed.map((unit) => unit.id)).toEqual(["a", "d"]);
    expect(groups.opened.map((unit) => unit.id)).toEqual(["c"]);
    expect(groups.exited.map((unit) => unit.id)).toEqual(["b"]);
  });
});

describe("contentLabel", () => {
  it("affiche le nombre et l'unité, ou rien", () => {
    expect(contentLabel(50, "CL")).toBe("50 cl");
    expect(contentLabel(1, "L")).toBe("1 L");
    expect(contentLabel(200, "G")).toBe("200 g");
    expect(contentLabel(null, "ML")).toBeNull();
    expect(contentLabel(30, null)).toBeNull();
    expect(contentLabel(30, "OZ")).toBeNull();
  });
});

describe("parseContent", () => {
  it("accepte un couple, le vide, et refuse le reste", () => {
    expect(parseContent("", "")).toEqual({ amount: null, unit: null });
    expect(parseContent("50", "CL")).toEqual({ amount: 50, unit: "CL" });
    expect(parseContent("50", "")).toBe(
      "Indique la contenance et son unité, ou laisse les deux vides",
    );
    expect(parseContent("", "ML")).toBe(
      "Indique la contenance et son unité, ou laisse les deux vides",
    );
    expect(parseContent("0", "ML")).toBe("La contenance doit être un nombre entre 1 et 100 000");
  });
});

describe("pieceSummary", () => {
  it("compte le stock, les ouvertes et les scellées", () => {
    expect(pieceSummary(1, 2)).toBe("3 en stock · 1 ouverte · 2 scellées");
    expect(pieceSummary(2, 0)).toBe("2 en stock · 2 ouvertes · 0 scellée");
    expect(pieceSummary(0, 1)).toBe("1 en stock · 0 ouverte · 1 scellée");
  });
});
