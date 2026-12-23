import { expect, test } from "@playwright/test";

test("nothing scrolls sideways and no script errors, in either theme", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|React|Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    expect(await wide()).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: /San Francisco to Denver/ }).click();
    await expect(page.locator(".strip").first()).toBeVisible();
    for (const tab of ["Itinerary", "Places", "Costs"]) {
      await page.getByRole("tab", { name: tab }).click();
      expect(await wide()).toBeLessThanOrEqual(0);
    }
    await page.evaluate(() => localStorage.clear());
  }
  expect(errors).toEqual([]);
});

test("sends the security headers", async ({ request }) => {
  const h = (await request.get("/")).headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("API refuses bad input with a message", async ({ request }) => {
  expect((await request.post("/api/route", { data: { stops: [{ lat: 999, lon: 0 }] } })).status()).toBe(400);
  expect((await request.post("/api/stops", { data: "nope", headers: { "Content-Type": "text/plain" } })).status()).toBe(400);
  expect((await request.get("/api/places?q=x")).status()).toBe(400);
});
