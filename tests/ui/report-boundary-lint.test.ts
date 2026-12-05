import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** 작업 지시서 T21: src/ui에서 KingdomState 타입을 import하면 lint가 실패한다. */
describe("ui lint boundary", () => {
  it("src/ui에서 KingdomState를 import하면 lint가 실패하고, IntelReport는 된다", () => {
    const bad = path.join(process.cwd(), "src", "ui", "kingdom-probe.ts");
    const good = path.join(process.cwd(), "src", "ui", "report-probe.ts");
    const eslintBin = path.join(process.cwd(), "node_modules", "eslint", "bin", "eslint.js");
    writeFileSync(
      bad,
      'import type { KingdomState } from "@game/types";\nexport type Probe = KingdomState;\n',
      "utf8",
    );
    writeFileSync(
      good,
      'import type { IntelReport } from "@game/types";\nexport type Probe = IntelReport;\n',
      "utf8",
    );
    try {
      const run = (file: string) =>
        spawnSync(process.execPath, [eslintBin, file], { cwd: process.cwd(), encoding: "utf8" });
      const r = run(bad);
      expect(r.status).not.toBe(0);
      expect(`${r.stdout}${r.stderr}`).toContain("KingdomState");
      expect(run(good).status).toBe(0);
    } finally {
      rmSync(bad, { force: true });
      rmSync(good, { force: true });
    }
  }, 30_000);
});
