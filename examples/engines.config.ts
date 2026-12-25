import { defineConfig } from "@playwright/test";

// Firefox and WebKit, each through its own driver. They need a screen with a window manager, or nothing can be in front of a page:
// `xvfb-run -a sh -c "openbox & pnpm test:engines"`.
export default defineConfig<{ engine: "firefox" | "webkit" }>({
  testDir: ".",
  testMatch: ["engines.spec.ts"],
  outputDir: "../.artifacts/engine-results",
  fullyParallel: false,
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  projects: [
    { name: "firefox", use: { engine: "firefox" } },
    { name: "webkit", use: { engine: "webkit" } },
  ],
});
