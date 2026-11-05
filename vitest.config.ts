import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The copied extension tests for in-page extraction need a DOM.
    environment: "jsdom",
    include: ["packages/*/src/**/*.test.ts"],
  },
});
