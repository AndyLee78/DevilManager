import { defineConfig } from "vitest/config";
import { alias } from "./config/alias.ts";

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["tests/**/*.stats.test.ts"],
    passWithNoTests: true,
    testTimeout: 600_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
