import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { alias } from "./config/alias.ts";

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "tests/**/*.stats.test.ts"],
  },
});
