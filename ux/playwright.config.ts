import { defineConfig } from "@playwright/test";
import path from "node:path";
import { PROJECTS } from "./matrix.ts";

const BASE = process.env.UX_BASE || "http://localhost:8299";
const fixture = process.env.UX_MODE !== "live";
const own = !process.env.UX_BASE_GIVEN; // no --base: serve the built app ourselves

export default defineConfig({
  testDir: "./checks",
  outputDir: "./test-results",
  timeout: 90_000,
  retries: 1, // only ready-timeouts (infra) throw; gate failures are rows and never retry (spec 3.5)
  workers: Number(process.env.UX_WORKERS || 1),
  reporter: [["list"]],
  use: {
    baseURL: BASE,
    headless: true,
    serviceWorkers: "block", // SW-served requests are invisible to page.route()
    locale: "en-US",
    timezoneId: "America/Denver",
    deviceScaleFactor: 1,
    launchOptions: fixture
      // Belt and braces: even if routing were bypassed, anything non-local dies on a dead proxy.
      ? { proxy: { server: "http://127.0.0.1:9", bypass: "localhost,127.0.0.1" } }
      : {},
  },
  projects: PROJECTS.map((p) => ({
    name: p.id,
    use: {
      viewport: p.viewport,
      isMobile: p.isMobile,
      hasTouch: p.hasTouch,
      userAgent: p.userAgent,
      colorScheme: p.theme,
      reducedMotion: p.reducedMotion ?? "no-preference",
    },
  })),
  webServer: fixture && own
    ? {
        command: "npx vite preview --port 8299 --strictPort",
        cwd: path.resolve(import.meta.dirname, "..", "frontend", "webapp"),
        url: BASE,
        reuseExistingServer: true,
        timeout: 60_000,
        // The preview proxy defaults to PROD. Point it at a dead local port so an escaped request fails closed.
        env: { REACT_APP_LOCAL_BACKEND: "true", REACT_APP_LOCAL_BACKEND_PORT: "1" },
      }
    : undefined,
});
