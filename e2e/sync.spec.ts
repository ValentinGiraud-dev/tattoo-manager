import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const dashboard = (page: Page) => page.getByRole("heading", { name: "Dashboard" });
const notifications = (page: Page) => page.getByRole("list", { name: "Notifications" });

async function openSettings(page: Page) {
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("button", { name: "Paramètres" })
    .click();
}

test("la synchronisation s'active avec iCloud Drive puis s'arrête", async ({ page }) => {
  await openSettings(page);
  await page.getByRole("button", { name: "Activer avec iCloud Drive" }).click();
  await expect(notifications(page)).toContainText("Synchronisation activée");
  await expect(page.getByText("À jour", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Arrêter", exact: true }).click();
  await page.getByRole("button", { name: "Arrêter la synchronisation" }).click();
  await expect(page.getByRole("button", { name: "Activer avec iCloud Drive" })).toBeVisible();
});

test.describe("version plus récente à l'ouverture", () => {
  test.use({ scenario: { locked: "unlocked", sync: "NEWER" } });

  test("elle est chargée avant d'afficher l'app", async ({ page }) => {
    await expect(notifications(page)).toContainText("Données de l’autre Mac chargées");
    await expect(dashboard(page)).toBeVisible();
  });
});

test.describe("clé changée sur l'autre Mac", () => {
  test.use({ scenario: { locked: "unlocked", sync: "ROTATED" } });

  test("le mot de passe de l'autre Mac est demandé", async ({ page }) => {
    const field = page.getByLabel("Mot de passe de l’autre Mac");
    await field.fill("faux");
    await page.getByRole("button", { name: "Charger les données" }).click();
    await expect(page.getByRole("alert")).toContainText("Mot de passe incorrect");
    await field.fill("nouveau secret");
    await page.getByRole("button", { name: "Charger les données" }).click();
    await expect(dashboard(page)).toBeVisible();
    await expect(notifications(page)).toContainText("a changé sur l’autre Mac");
  });
});

test.describe("données encore dans iCloud", () => {
  test.use({ scenario: { locked: "unlocked", sync: "PENDING" } });

  test("l'app attend, mais peut s'ouvrir", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Des données arrivent d’iCloud" }),
    ).toBeVisible();
    await expect(dashboard(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Ouvrir sans attendre" }).click();
    await expect(dashboard(page)).toBeVisible();
    await expect(page.getByText("Attends avant de modifier")).toBeVisible();
  });

  test("elle s'ouvre seule quand tout est arrivé", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Des données arrivent d’iCloud" }),
    ).toBeVisible();
    await page.evaluate(() => {
      const fake = (window as unknown as { __sync: { state: string } }).__sync;
      fake.state = "NEWER";
    });
    await expect(notifications(page)).toContainText("Données de l’autre Mac chargées", {
      timeout: 10_000,
    });
  });
});

test.describe("conflit", () => {
  test.use({ scenario: { locked: "unlocked", sync: "CONFLICT" } });

  test("garder ce Mac demande une confirmation renforcée", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Les deux Macs ont changé" })).toBeVisible();
    await expect(page.getByText("2 changements depuis")).toBeVisible();
    await page.getByRole("button", { name: "Garder ce Mac" }).click();
    const dialog = page.getByRole("alertdialog");
    const go = dialog.getByRole("button", { name: "Garder les données de ce Mac" });
    await expect(go).toBeDisabled();
    await dialog.getByLabel(/Pour confirmer, tapez/).fill("REMPLACER");
    await go.click();
    await expect(dashboard(page)).toBeVisible();
    await openSettings(page);
    await expect(page.getByRole("button", { name: "Voir les versions écartées…" })).toBeVisible();
  });

  test("prendre l'autre version recharge l'app", async ({ page }) => {
    await page.getByRole("button", { name: "Prendre cette version" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Mac de l’atelier");
    await dialog.getByLabel(/Pour confirmer, tapez/).fill("REMPLACER");
    await dialog.getByRole("button", { name: "Remplacer les données de ce Mac" }).click();
    await expect(notifications(page)).toContainText("Données de l’autre Mac chargées");
  });

  test("décider plus tard laisse un bandeau vers les réglages", async ({ page }) => {
    await page.getByRole("button", { name: "Décider plus tard" }).click();
    await expect(dashboard(page)).toBeVisible();
    await page.getByRole("button", { name: "Choisir", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Les deux Macs ont changé" })).toBeVisible();
  });
});

test.describe("Mac neuf", () => {
  test.use({ scenario: { locked: "setup" } });

  test("un mauvais mot de passe est expliqué", async ({ page }) => {
    await page.getByRole("button", { name: "Synchroniser avec un autre Mac" }).click();
    await expect(page.getByText("iCloud Drive", { exact: true })).toBeVisible();
    await page.getByLabel("Mot de passe Tracink de l’autre Mac").fill("faux");
    await page.getByRole("button", { name: "Récupérer les données" }).click();
    await expect(page.getByRole("alert")).toContainText("Mot de passe incorrect");
  });
});
