import { pickCalendarDay } from "./date-field";
import { expect, test } from "./fixtures";

test("la date d'ouverture d'une pièce se choisit dans la fenêtre du lot", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Produits" })
    .click();
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  await page.getByLabel("Nom *").fill("Noir");
  await page.getByLabel("Marque").fill("Dynamic");
  await page.getByRole("button", { name: "Usage multiple" }).click();
  await page.getByLabel("Durée après ouverture (mois)").fill("12");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dynamic Noir" })).toBeVisible();
  await page.getByRole("button", { name: "Ajouter un lot" }).click();

  await page.getByLabel("Numéro de lot *").fill("N-1");
  await pickCalendarDay(page, "Date d'expiration *", "15");
  await page.getByLabel("Nombre de pièces reçues *").fill("2");
  await page.getByRole("button", { name: "Enregistrer la réception" }).click();
  await page.getByRole("button", { name: /Lot N-1/ }).click();
  const lot = page.getByRole("dialog", { name: "Dynamic Noir" });
  await expect(lot.getByRole("heading", { name: "Pièces" })).toBeVisible();

  await lot.getByRole("button", { name: "Ouvrir", exact: true }).click();
  const opener = lot.getByLabel("Ouvert le");
  await pickCalendarDay(page, "Ouvert le", "15");

  await expect(page.getByRole("dialog", { name: "Choisir une date" })).toBeHidden();
  await expect(opener).toHaveValue(/^15\/\d{2}\/20\d{2}$/);

  await lot.getByRole("button", { name: "Fermer" }).click();
  await expect(lot).toBeHidden();
  await expect(page.getByRole("heading", { name: "Dynamic Noir" })).toBeVisible();
});

test("un lot à usage unique propose d'ajouter ou de retirer du stock", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Produits" })
    .click();
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  await page.getByLabel("Nom *").fill("Aiguilles");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Aiguilles" })).toBeVisible();
  await page.getByRole("button", { name: "Ajouter un lot" }).click();

  await page.getByLabel("Numéro de lot *").fill("A-9");
  await page.getByLabel("Date d'expiration *").fill("15/12/2030");
  await page.getByLabel("Quantité reçue *").fill("10");
  await page.getByRole("button", { name: "Enregistrer la réception" }).click();
  await page.getByRole("button", { name: /Lot A-9/ }).click();

  const lot = page.getByRole("dialog", { name: "Aiguilles" });
  await expect(lot.getByRole("heading", { name: "Ajouter au stock" })).toBeVisible();
  await expect(lot.getByRole("heading", { name: "Retirer du stock" })).toBeVisible();
});
