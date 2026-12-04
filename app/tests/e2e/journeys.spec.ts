// E2E-1 and E2E-2 (ADR-006 §3.5): real browser, real `next start`, real OpenRouter + Jev.
// Assertions target structure and rule-determined outcomes, never the model's wording.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const IMAGES = path.resolve(__dirname, "..", "..", "..", "assets", "example-images");

function watchPage(page: Page) {
  const consoleErrors: string[] = [];
  const bodies: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  page.on("response", async (r) => {
    if (!r.url().includes("/api/")) return;
    try {
      bodies.push(await r.text());
    } catch {
      // streamed bodies may be unavailable
    }
  });
  return { consoleErrors, bodies };
}

async function submitCase(page: Page, opts: { type: "Reklamacja" | "Zwrot"; order: string; reason?: string; image: string }) {
  await page.goto("/");
  await expect(page.getByText("Data biznesowa: 2026-07-01")).toBeVisible();
  await page.getByRole("radio", { name: opts.type }).click();
  await page.getByRole("textbox", { name: "Numer zamówienia" }).fill(opts.order);
  await page.getByRole("textbox", { name: "Numer zamówienia" }).press("Tab");
  await expect(page.getByText(/Zamówienie z \d{4}-\d{2}-\d{2}/)).toBeVisible();
  if (opts.reason) await page.getByRole("textbox", { name: /Opis problemu/ }).fill(opts.reason);
  await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, opts.image));
  await expect(page.getByRole("button", { name: "Usuń zdjęcie" })).toBeVisible();
  await page.getByRole("button", { name: "Wyślij" }).click();
  // AC-12: the progress list names the 4 steps in order.
  const progress = page.getByText("Przetwarzanie sprawy").locator("..");
  await expect(progress).toContainText("Analiza zdjęcia");
  const text = await progress.innerText();
  const order = ["Analiza zdjęcia", "Reguły", "Model decyzyjny", "Uzasadnienie"].map((s) => text.indexOf(s));
  expect(order.every((v, i) => v >= 0 && (i === 0 || v > (order[i - 1] ?? -1)))).toBe(true);
  await page.waitForURL(/\/sprawy\/[0-9a-f-]{36}$/, { timeout: 180_000 });
}

async function firstMessageText(page: Page): Promise<string> {
  const first = page.locator("text=Propozycja wymaga zatwierdzenia przez pracownika obsługi.").first();
  await expect(first).toBeVisible();
  return page.locator("main").innerText();
}

function expectSectionsInOrder(text: string) {
  const idx = ["Decyzja:", "Uzasadnienie", "Następne kroki", "Propozycja wymaga zatwierdzenia przez pracownika obsługi."].map((s) =>
    text.indexOf(s),
  );
  expect(idx.every((v) => v >= 0)).toBe(true);
  expect([...idx].sort((a, b) => a - b)).toEqual(idx);
}

test("E2E-1 complaint: order 1612, phone-1.jpg, follow-up with a tool, confirm (AC-01…AC-45)", async ({ page }) => {
  const w = watchPage(page);
  await submitCase(page, {
    type: "Reklamacja",
    order: "1612",
    reason: "Pęknięte szkło z tyłu po upadku z biurka",
    image: "phone-1.jpg",
  });
  const text = await firstMessageText(page);
  expectSectionsInOrder(text);
  await expect(page.getByText("Gwarancja 24 mies.: spełniona", { exact: true })).toBeVisible();
  await expect(page.getByText("Znany problem: nieobjęty gwarancją", { exact: true })).toBeVisible();
  for (const q of ["Zgodność ze znanym problemem", "Uszkodzenie z winy użytkownika", "Rekomendowana decyzja"]) {
    await expect(page.getByText(q).first()).toBeVisible();
  }
  expect((text.match(/\d+(,|\.)\d%/g) ?? []).length).toBeGreaterThanOrEqual(3);

  // Follow-up with a read-only tool (AC-42, AC-43).
  await page.getByPlaceholder("Zadaj pytanie lub dodaj informację o sprawie…").fill("Czy klient ma inne reklamacje?");
  await page.getByRole("button", { name: "Wyślij" }).click();
  await expect(page.getByText(/Sprawdzono historię klienta|Sprawdzono zamówienie|Przeszukano karty produktów/).first()).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByRole("button", { name: "Wyślij" })).toBeVisible();
  await expect(page.getByText("Odpowiedź przerwana")).toHaveCount(0);

  // Confirm (AC-45, AC-47).
  await page.getByRole("button", { name: "Zatwierdź decyzję" }).click();
  await expect(page.getByText(/Decyzja końcowa: .+ \(ai\)/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Zatwierdź decyzję" })).toHaveCount(0);

  expect(w.consoleErrors).toEqual([]);
  const key = process.env.OPENROUTER_API_KEY ?? "";
  expect(key.length).toBeGreaterThan(10);
  for (const b of w.bodies) expect(b.includes(key)).toBe(false);
});

test("E2E-2 return: order 4897 day 15, laptop-1.png (JPEG named .png), override (AC-18, AC-23, AC-46)", async ({ page }) => {
  const w = watchPage(page);
  await submitCase(page, { type: "Zwrot", order: "4897", image: "laptop-1.png" });
  const text = await firstMessageText(page);
  expectSectionsInOrder(text);
  expect(text).toContain("Decyzja: Odrzucono");
  const windowRule = page.getByText("Okno zwrotu 14 dni: niespełnione", { exact: true });
  await expect(windowRule).toBeVisible();
  await expect(windowRule.locator("..")).toContainText("twarda");
  await expect(page.getByText("Dni od zakupu: 15", { exact: true })).toBeVisible();
  // Thumbnail served by GET /api/cases/{id}/image loads.
  const img = page.locator('img[src*="/api/cases/"]').first();
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  // Override with a justification (AC-46).
  await page.getByRole("button", { name: "Zmień decyzję" }).click();
  await page.getByRole("radio", { name: "Uznaj" }).click();
  await page.getByRole("textbox", { name: "Uzasadnienie zmiany" }).fill("Klient przedstawił dowód dostawy 2026-06-18.");
  await page.getByRole("button", { name: "Zapisz" }).click();
  await expect(page.getByText("Decyzja końcowa: Uznano (człowiek)")).toBeVisible();

  // Case list shows it (AC-49).
  await page.getByRole("link", { name: "Sprawy" }).click();
  await expect(page.getByRole("cell", { name: "człowiek" }).first()).toBeVisible();
  expect(w.consoleErrors).toEqual([]);
});
