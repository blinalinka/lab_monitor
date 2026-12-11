import { defineConfig, devices } from "@playwright/test";

const port = 4178;
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: 2,
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL: `http://127.0.0.1:${port}/lab-monitor/`,
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort --base /lab-monitor/`,
    url: `http://127.0.0.1:${port}/lab-monitor/`,
    reuseExistingServer: false,
  },
});
