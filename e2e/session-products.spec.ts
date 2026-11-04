import { expect, test } from "./fixtures";

test("on prépare les produits, on les valide, et un retrait va dans l'historique", async ({
  page,
}) => {
  await page.getByRole("navigation").getByRole("button", { name: "Séances" }).click();
  await page.getByRole("row", { name: /Léa Martin/ }).click();
  await expect(page.getByRole("heading", { name: "Produits utilisés" })).toBeVisible();

  await page.getByRole("button", { name: "Ajouter un produit" }).click();
  const picker = page.locator("#session-usages");
  await expect(picker.getByText("Aiguilles", { exact: true })).toBeVisible();
  await expect(picker.getByText("Encres", { exact: true })).toBeVisible();
  await expect(picker.getByText("Dynamic Noir").first()).toBeHidden();

  await picker.getByText("Encres", { exact: true }).click();
  await expect(picker.getByText("Lot DN-1 · Ouvert")).toBeVisible();
  await expect(picker.getByText("Lot DN-2 · Sera ouverte à la validation")).toBeVisible();
  await expect(picker.getByText("Lot DN-1")).toHaveCount(1);

  await picker.getByPlaceholder("Rechercher un lot…").fill("Dynamic");
  await expect(picker.getByText("Lot DN-1")).toBeVisible();
  await picker.getByPlaceholder("Rechercher un lot…").fill("");

  await picker.getByText("Aiguilles", { exact: true }).click();
  await picker.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "À valider" })).toBeVisible();
  await expect(picker.getByText("Aiguilles 3RL")).toBeVisible();
  await expect(picker.getByText("Lot A-9")).toHaveCount(0);

  await page.getByRole("button", { name: "Retirer" }).click();
  await expect(page.getByRole("heading", { name: "À valider" })).toHaveCount(0);
  await picker.getByText("Aiguilles", { exact: true }).click();
  await expect(picker.getByText("Lot A-9")).toBeVisible();

  await picker.getByRole("button", { name: "Ajouter", exact: true }).click();
  await page.getByRole("button", { name: "Valider les produits" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Valider ces produits pour la séance ?" });
  await expect(dialog).toContainText("Aiguilles 3RL");
  await expect(dialog).toContainText("20 → 19");
  await dialog.getByRole("button", { name: "Valider les produits" }).click();
  await expect(page.getByRole("list", { name: "Notifications" })).toContainText(
    "Aiguilles 3RL lié à la séance",
  );
  await expect(page.getByRole("heading", { name: "À valider" })).toHaveCount(0);
  await expect(picker.getByRole("button", { name: "Aiguilles 3RL" })).toBeVisible();
  await expect(picker.getByText("20 restants")).toHaveCount(0);

  await page.getByRole("button", { name: "Retirer" }).click();
  const removal = page.getByRole("alertdialog", { name: "Retirer ce produit de la séance ?" });
  await removal.getByLabel("Motif *").fill("Mauvais lot");
  await removal.getByRole("button", { name: "Retirer" }).click();
  await expect(page.getByRole("list", { name: "Notifications" })).toContainText("Produit retiré");
  await expect(picker.getByRole("button", { name: "Aiguilles 3RL" })).toHaveCount(0);

  const history = picker.locator("details").filter({ hasText: "Historique" });
  await expect(history).not.toHaveAttribute("open", "");
  await history.locator("summary").click();
  await expect(history).toContainText("Mauvais lot");

  await picker.getByText("Encres", { exact: true }).click();
  await picker.getByRole("button", { name: "Ajouter", exact: true }).first().click();
  await page.getByRole("button", { name: "Valider les produits" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Valider les produits" }).click();
  await expect(picker.getByRole("button", { name: "Dynamic Noir" }).first()).toBeVisible();
});
