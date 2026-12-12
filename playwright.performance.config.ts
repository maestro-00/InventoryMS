import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.INVENTORYMS_E2E_PORT ?? 5173);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("INVENTORYMS_E2E_PORT must be a valid TCP port.");
const origin = `http://127.0.0.1:${String(port)}`;

export default defineConfig({
  testDir: "tests",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  timeout: 300_000,
  use: {
    baseURL: origin,
    trace: "on-first-retry",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `VITE_API_MOCKING=true VITE_INVENTORYX_ORIGIN=${origin} VITE_E2E_OFFLINE_BRIDGE=true pnpm build && pnpm preview --host 127.0.0.1 --port ${String(port)}`,
    url: origin,
    reuseExistingServer: false,
    timeout: 300_000,
  },
  projects: [
    {
      name: "chromium-production",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
});
