import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("engine lint boundary", () => {
  it("src/engine에서 Math.random()을 쓰면 lint가 실패한다", () => {
    const filePath = path.join(process.cwd(), "src", "engine", "purity-probe.ts");
    const eslintBin = path.join(process.cwd(), "node_modules", "eslint", "bin", "eslint.js");
    writeFileSync(filePath, "export const roll = Math.random()\n", "utf8");

    try {
      const result = spawnSync(process.execPath, [eslintBin, filePath], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;

      expect(result.status).not.toBe(0);
      expect(output).toContain("no-restricted-properties");
    } finally {
      rmSync(filePath, { force: true });
    }
  }, 30_000);
});
