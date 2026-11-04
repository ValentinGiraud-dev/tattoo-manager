import { pickCalendarDay } from "./date-field";
import { expect, test } from "./fixtures";

test("un lot à usage multiple porte une contenance, visible à la séance", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Produits" })
    .click();
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  await page.getByLabel("Nom *").fill("Savon vert");
  await page.getByRole("button", { name: "Usage multiple" }).click();
  await page.getByRole("spinbutton", { name: /Contenance/ }).fill("50");
  await page.getByLabel("Unité").selectOption("CL");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Savon vert" })).toBeVisible();
  await page.getByRole("button", { name: "Ajouter un lot" }).click();
  await page.getByLabel("Numéro de lot *").fill("SV-1");
  await pickCalendarDay(page, "Date d'expiration *", "15");
  await page.getByLabel("Nombre de pièces reçues *").fill("2");
  await page.getByRole("button", { name: "Enregistrer la réception" }).click();

  await expect(page.getByRole("list", { name: "Notifications" })).toContainText(
    "Lot ajouté au stock",
  );
  await expect(page.getByRole("button", { name: /Lot SV-1/ })).toContainText("50 cl");

  await page.getByRole("navigation").getByRole("button", { name: "Séances" }).click();
  await page.getByRole("row", { name: /Léa Martin/ }).click();
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  const picker = page.locator("#session-usages");
  await picker.getByPlaceholder("Rechercher un lot…").fill("Savon");
  await expect(picker.getByText("Lot SV-1 · 50 cl")).toBeVisible();

  await picker.getByRole("button", { name: "Ajouter", exact: true }).click();
  await page.getByRole("button", { name: "Valider les produits" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("50 cl");
  await dialog.getByRole("button", { name: "Valider les produits" }).click();
  await expect(picker.getByText("Lot SV-1 · 50 cl")).toBeVisible();
});
