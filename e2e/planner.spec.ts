import { expect, test, type Page } from "@playwright/test";
import { answer } from "../tests/fake-services.mjs";

// Wikipedia is asked by the browser, so it is replaced here rather than in the server.
test.beforeEach(async ({ context }) => {
  await context.route(/en\.wikipedia\.org|www\.wikidata\.org/, async (r) => {
    const res = answer(r.request().url());
    await r.fulfill({ status: 200, body: await res!.text(), headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
  });
});

const planExample = async (page: Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: /San Francisco to Denver/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "San Francisco to Denver" })).toBeVisible();
  await expect(page.locator(".strip").first()).toBeVisible();
};
const pick = async (page: Page, label: string, text: string, option: RegExp) => {
  await page.getByRole("combobox", { name: label }).fill(text);
  await page.getByRole("option", { name: option }).click();
};

test("plans a typed trip, by keyboard, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Plan trip" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Pick a place" })).toBeVisible();
  const start = page.getByRole("combobox", { name: "Start" });
  await start.fill("san f");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await start.press("Enter");
  await expect(start).toHaveValue(/San Francisco, California/);
  await pick(page, "Destination", "denv", /Denver/);
  await page.getByRole("button", { name: "Plan trip" }).click();
  await expect(page.getByText("1,172 mi", { exact: true }).first()).toBeVisible();
  expect(page.url()).toContain("?t=");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "San Francisco to Denver" })).toBeVisible();
  await expect(page.getByText("Into Nevada")).toBeVisible();
});

test("text that was never picked does not count as a place", async ({ page }) => {
  await page.goto("/");
  const start = page.getByRole("combobox", { name: "Start" });
  await start.fill("nowhere at all");
  await expect(page.getByText(/No match/)).toBeVisible();
  await page.getByLabel("Travellers").focus();
  await expect(start).toHaveValue("");
});

test("adds a found place, reroutes, and can undo it", async ({ page }) => {
  await planExample(page);
  await page.getByRole("button", { name: "Find food" }).first().click();
  await expect(page.getByRole("heading", { name: "Test Diner" })).toBeVisible();
  // Names come from the public. They must show as text.
  await expect(page.getByRole("heading", { name: "<b>Test Cafe</b>" })).toBeVisible();
  await page.getByLabel("Hide chains").check();
  await expect(page.getByRole("heading", { name: "Test Chain" })).toHaveCount(0);
  await page.locator("li", { hasText: "Test Diner" }).getByRole("button", { name: "Add to trip" }).click();
  await expect(page.getByText("Added Test Diner")).toBeVisible();
  await page.getByRole("tab", { name: "Itinerary" }).click();
  await expect(page.getByRole("heading", { name: "Test Diner" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Test Diner" })).toHaveCount(0);
});

test("sights come with their article, most read first", async ({ page }) => {
  await planExample(page);
  await page.getByRole("tab", { name: "Places" }).click();
  await expect(page.getByText("Great Salt Lake is a place used in tests.")).toBeVisible();
  await expect(page.locator(".places h3").first()).toHaveText("Great Salt Lake");
});

test("changing the car changes the fuel cost", async ({ page }) => {
  await planExample(page);
  const fuel = page.locator(".facts div", { hasText: "Fuel" }).locator("dd");
  await expect(fuel).toHaveText(/^\$\d+$/);
  const before = await fuel.innerText();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: /Change car/ }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Year").selectOption("2024");
  await d.getByLabel("Make").selectOption("Toyota");
  await d.getByLabel("Model").selectOption({ index: 1 });
  await d.getByLabel("Engine").selectOption({ index: 1 });
  await expect(d.getByRole("status")).toContainText("does not list tank sizes");
  await d.getByRole("button", { name: "Use this car" }).click();
  await page.getByRole("button", { name: "Update trip" }).click();
  await expect(fuel).not.toHaveText(before);
  await expect(fuel).toHaveText(/^\$\d+$/);
});

test("costs add up and say what is missing", async ({ page }) => {
  await planExample(page);
  await page.getByRole("tab", { name: "Costs" }).click();
  await expect(page.getByText("Total so far")).toBeVisible();
  await page.getByLabel("Fuel, per gallon").fill("4");
  await page.getByLabel("Lodging, per night").fill("100");
  await page.getByLabel("Food, per person a day").fill("50");
  await page.getByLabel("Tolls, whole trip").fill("0");
  const cell = (row: string) => page.getByRole("row", { name: new RegExp(`^${row}`) }).getByRole("cell").innerText().then((t) => +t.replace(/[$,]/g, ""));
  await expect(page.getByRole("row", { name: /^Total \$/ })).toBeVisible();
  expect(Math.abs((await cell("Fuel")) + (await cell("Lodging")) + (await cell("Food")) - (await cell("Total")))).toBeLessThanOrEqual(1);
});

test("saves, deletes and restores trips in the browser", async ({ page }) => {
  await planExample(page);
  await page.getByRole("button", { name: "Trips" }).click();
  await page.getByRole("button", { name: "Save this trip" }).click();
  await page.getByRole("button", { name: /start a new trip/ }).click();
  await expect(page.getByRole("heading", { name: "Where are you headed?" })).toBeVisible();
  await page.getByRole("button", { name: "Trips" }).click();
  await page.getByRole("button", { name: /^Delete/ }).click();
  await expect(page.getByText("No saved trips yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^San Francisco to Denver/ }).click();
  await expect(page.locator(".strip").first()).toBeVisible();
});

test("exports a GPX file and a calendar", async ({ page }) => {
  await planExample(page);
  for (const [name, ext] of [["Download GPX", ".gpx"], ["Add to calendar", ".ics"]] as const) {
    await page.getByRole("button", { name: "Share" }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
    expect(file.suggestedFilename()).toBe(`san-francisco-to-denver${ext}`);
    await page.getByRole("button", { name: "Close" }).click();
  }
});

test("says what went wrong when a service fails, and recovers", async ({ page }) => {
  let down = true;
  await page.route("**/api/route", (r) => (down ? r.fulfill({ status: 502, json: { error: "The routing service is not answering right now. Try again in a minute." } }) : r.continue()));
  await page.goto("/");
  await page.getByRole("button", { name: /San Francisco to Denver/ }).click();
  await expect(page.getByText("The routing service is not answering")).toBeVisible();
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".strip").first()).toBeVisible();
});

test("a damaged link opens an empty form", async ({ page }) => {
  await page.goto("/?t=broken");
  await expect(page.getByText("That trip link is damaged")).toBeVisible();
  await expect(page.getByRole("button", { name: "Plan trip" })).toBeVisible();
});

test.describe("offline", () => {
test.use({ serviceWorkers: "allow" });
test("opens the last trip with no signal", async ({ page, context }) => {
  await planExample(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first visit loads before the worker takes over, so it needs one more look while online.
  await page.reload();
  await expect(page.getByText("Into Nevada")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Into Nevada")).toBeVisible();
});
});

test("keeps every official alert, with the milder ones folded", async ({ page }) => {
  await page.route("**/api/conditions", async (route) => {
    const { points } = route.request().postDataJSON() as { points: unknown[] };
    const alerts = ["Blizzard Warning", "High Wind Warning", "Winter Storm Watch", "Wind Advisory", "Cold Weather Advisory"].map((event, i) => ({ points: [i], alert: { id: `${i}`, event, headline: event, severity: "Severe", area: "Here", starts: 0, ends: 1, url: "https://weather.gov" } }));
    await route.fulfill({ json: { weather: points.map(() => null), status: "ok", source: "Open-Meteo", alerts, alertsStatus: "ok" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /San Francisco to Denver/ }).click();
  await expect(page.getByText("High Wind Warning")).toBeVisible();
  await expect(page.getByText("Cold Weather Advisory")).toBeHidden();
  await page.getByText("3 more alerts").click();
  await expect(page.getByText("Cold Weather Advisory")).toBeVisible();
});
