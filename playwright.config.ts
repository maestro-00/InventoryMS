import { defineConfig, devices } from "@playwright/test";

const testPort = Number(process.env.INVENTORYMS_E2E_PORT ?? 5173);
if (!Number.isInteger(testPort) || testPort < 1024 || testPort > 65535)
  throw new Error("INVENTORYMS_E2E_PORT must be a port from 1024 to 65535.");
const testOrigin = `http://127.0.0.1:${String(testPort)}`;

const viewports = {
  mobile: { width: 320, height: 800 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
} as const;

export default defineConfig({
  testDir: "tests",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Browser journeys occasionally hit transient cross-engine navigation/render races in CI.
  // Keep local runs strict while giving CI one diagnostic retry before failing the gate.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
    },
  },
  use: {
    baseURL: testOrigin,
    trace: "on-first-retry",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // No live InventoryX is assumed in CI, so the journey runs against the in-browser
    // mock provider. Provider verification is a separate, explicit gate.
    // Offline bridge enables IndexedDB Scenario D harnesses for US4 browser/quality specs.
    // Run browser acceptance against the same production bundle users receive. In dev,
    // a page reload can cancel a lazy MSW chunk and surface an unhandled import rejection.
    command: `VITE_API_MOCKING=true VITE_INVENTORYX_ORIGIN=${testOrigin} VITE_E2E_OFFLINE_BRIDGE=true pnpm build && pnpm preview --host 127.0.0.1 --port ${String(testPort)}`,
    url: testOrigin,
    reuseExistingServer: false,
    timeout: 300_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: viewports.desktop },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"], viewport: viewports.desktop },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: viewports.desktop },
    },
  ],
});
