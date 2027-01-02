import { defineConfig } from "@playwright/test";

const app = "http://127.0.0.1:4317";
const fixture = "http://127.0.0.1:4318";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: app,
    viewport: { width: 1440, height: 900 },
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox", "--disable-dev-shm-usage"] }
      : {},
  },
  webServer: [
    {
      command: "node e2e/supabase-fixture.mjs",
      url: fixture + "/__ready",
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 4317",
      url: app,
      timeout: 150_000,
      reuseExistingServer: false,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: fixture,
        NEXT_PUBLIC_GOOGLE_SIGN_IN_ENABLED: "true",
        NEXT_PUBLIC_HIDE_EMAIL_LOGIN: "false",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "browser-test-public-key",
        SUPABASE_SERVICE_ROLE_KEY: "",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
        GMAIL_OAUTH_REDIRECT_URI: "",
        GROW_TRACK_GMAIL_OAUTH_ENABLED: "",
        GEMINI_API_KEY: "",
        GROQ_API_KEY: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
