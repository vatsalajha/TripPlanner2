import { defineConfig, devices } from "@playwright/test";

const PORT = 3123;
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 20_000,
  use: { actionTimeout: 6_000, baseURL: `http://localhost:${PORT}`, timezoneId: "America/Los_Angeles", locale: "en-US", serviceWorkers: "block", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone|basics/ },
  ],
  webServer: {
    // Every outside service is replaced, so tests are repeatable and never load donated servers.
    command: `npx next start -p ${PORT}`,
    env: { FAKE_SERVICES: "1", NODE_OPTIONS: `--import ${new URL("./tests/fake-services.mjs", import.meta.url).href}` },
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
  },
});
