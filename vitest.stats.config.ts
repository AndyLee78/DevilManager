import { defineConfig } from "vitest/config";
import { alias } from "./config/alias.ts";

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["tests/**/*.stats.test.ts"],
    passWithNoTests: true,
  },
});
