import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { alias } from "./config/alias.ts";

export default defineConfig({
  // GitHub Pages는 https://<계정>.github.io/<저장소>/ 아래에 올라가므로 배포 빌드에서만 하위 경로를 쓴다.
  base: process.env.PAGES_BASE ?? "/",
  plugins: [react()],
  resolve: { alias },
  // 코드 작업 워크트리는 본 폴더 아래 .claude/worktrees/에 있다. 본 폴더의 개발 서버가 그 파일을 지켜보지 않게 한다.
  server: { watch: { ignored: ["**/.claude/**"] } },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "tests/**/*.stats.test.ts"],
    // 기술 설계서 9절: engine/만 90% 이상. UI는 요구하지 않는다.
    coverage: {
      provider: "v8",
      include: ["src/engine/**/*.ts"],
      reporter: ["text-summary", "text"],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
  },
});
