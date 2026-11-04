import type { Page } from "@playwright/test";

/** Ouvre le calendrier du champ et choisit un jour du mois affiché. */
export async function pickCalendarDay(page: Page, label: string, day: string) {
  await page
    .getByLabel(label)
    .locator("..")
    .getByRole("button", { name: "Ouvrir le calendrier" })
    .click();
  await page
    .getByRole("dialog", { name: "Choisir une date" })
    .getByRole("button", { name: day, exact: true })
    .click();
}
