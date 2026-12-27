import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Matches the Convex runtime (Web Crypto, fetch, no Node built-ins).
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
