import { pickCalendarDay } from "./date-field";
import { expect, test } from "./fixtures";

async function openProducts(page: import("@playwright/test").Page) {
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Produits" })
    .click();
}

test("un lot reçu avant les fiches est signalé, puis rattaché à sa nouvelle fiche", async ({
  page,
}) => {
  await openProducts(page);
  await expect(page.getByRole("heading", { name: "1 lot sans fiche produit" })).toBeVisible();
  await page.getByRole("button", { name: /Encre rouge/ }).click();

  await expect(page.getByText("Lot sans fiche produit.")).toBeVisible();
  await page.getByRole("button", { name: "Créer la fiche produit" }).click();

  // Pré-remplie avec le lot, qui est coché pour être rattaché.
  await expect(page.getByLabel("Nom *")).toHaveValue("Encre rouge");
  await expect(page.getByRole("checkbox", { name: /Encre rouge · lot ER-1/ })).toBeChecked();
  await page.getByLabel("Marque").fill("Dynamic");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("list", { name: "Notifications" })).toContainText(
    "Fiche créée · 1 lot rattaché",
  );

  await expect(page.getByRole("heading", { name: "Dynamic Encre rouge" })).toBeVisible();
  await expect(page.getByLabel("Nom *")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Modifier la fiche" })).toBeVisible();
  // Le lot est périmé : son stock est compté à part.
  await expect(page.getByText("0 en stock · 4 dans des lots périmés").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Lot ER-1/ })).toBeVisible();

  await page.getByRole("button", { name: "← Produits" }).click();
  await expect(page.getByRole("heading", { name: /sans fiche produit/ })).toBeHidden();
  await expect(page.getByRole("row", { name: /Dynamic Encre rouge/ })).toBeVisible();
});

test("enregistrer la fiche ramène en haut, le défilement n'est pas bloqué", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 520 });
  await openProducts(page);
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  await page.getByLabel("Nom *").fill("Savon vert");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Savon vert" })).toBeVisible();

  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  const before = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return 0;
    main.scrollTop = main.scrollHeight;
    return main.scrollTop;
  });
  expect(before).toBeGreaterThan(0);

  await page.getByLabel("Nom *").fill("Savon vert doux");
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.getByRole("heading", { name: "Savon vert doux" })).toBeInViewport();
  await expect(page.getByLabel("Nom *")).toHaveCount(0);
  const after = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return { top: -1, max: -1 };
    return { top: main.scrollTop, max: Math.max(0, main.scrollHeight - main.clientHeight) };
  });
  expect(after.top).toBe(0);
  expect(after.top).toBeLessThanOrEqual(after.max);
});

test("le délai d'expiration se règle sur la fiche et le lot périmé reste signalé", async ({
  page,
}) => {
  await openProducts(page);
  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  await page.getByLabel("Nom *").fill("Cartouches 3RL");
  const expiry = page.getByRole("group", { name: "Alerte d'expiration" });
  await expiry.getByLabel("Délai d'alerte").fill("14");
  await page.getByRole("checkbox", { name: /Encre rouge · lot ER-1/ }).check();
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Cartouches 3RL" })).toBeVisible();
  await expect(page.locator("dt:text-is('Expiration') + dd")).toHaveText("Alerte 14 jours avant");
  await expect(page.getByText("Périmé : lot ER-1, exp. 1 septembre 2026.")).toBeVisible();

  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  await page
    .getByRole("group", { name: "Alerte d'expiration" })
    .getByLabel("Pas d'alerte pour ce produit")
    .check();
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.locator("dt:text-is('Expiration') + dd")).toHaveText("Pas d'alerte");
  await expect(page.getByText("Périmé : lot ER-1, exp. 1 septembre 2026.")).toBeVisible();
});

test("recevoir un lot d'un produit sans fiche : la fiche se crée en chemin", async ({ page }) => {
  await openProducts(page);
  await page.getByRole("button", { name: "Ajouter un lot" }).click();
  await page.getByRole("button", { name: "Créer une fiche produit" }).click();

  await page.getByLabel("Nom *").fill("Gants nitrile M");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();

  // Retour à la réception, avec la nouvelle fiche choisie.
  await expect(page.getByRole("heading", { name: "Réception d'un lot" })).toBeVisible();
  await expect(page.getByLabel("Fiche produit *")).toHaveValue("p1");
  await expect(page.getByText("Usage unique", { exact: true })).toBeVisible();
  await page.getByLabel("Numéro de lot *").fill("GN-24");
  await pickCalendarDay(page, "Date d'expiration *", "15");
  await page.getByLabel("Quantité reçue *").fill("100");
  await page.getByRole("button", { name: "Enregistrer la réception" }).click();

  await expect(page.getByRole("heading", { name: "Gants nitrile M" })).toBeVisible();
  await expect(page.getByText("Fiche produit", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ouvrir la fiche" })).toBeVisible();
});
