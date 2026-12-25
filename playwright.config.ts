import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 3,
  fullyParallel: true, // the primary journey is serial inside its own describe; every other test has its own user
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx next build && npx next start -p 3100",
    url: "http://localhost:3100/login",
    timeout: 300_000,
    reuseExistingServer: false,
    env: { PGLITE_DIR: "memory", DATABASE_URL: "", COOKIE_SECURE: "false", SIGNUP_LIMIT: "500" },
  },
});
