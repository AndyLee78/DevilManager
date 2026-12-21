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
      // ESLint는 켜는 데 오래 걸린다. 두 파일을 한 번에 검사하고 파일마다 결과를 본다.
      const r = spawnSync(process.execPath, [eslintBin, "--format", "json", bad, good], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      expect(r.status).toBe(1);
      const results = JSON.parse(r.stdout) as {
        filePath: string;
        errorCount: number;
        messages: { message: string }[];
      }[];
      const of = (file: string) => results.find((x) => x.filePath === file)!;
      expect(of(bad).errorCount).toBe(1);
      expect(of(bad).messages[0]!.message).toContain("KingdomState");
      expect(of(good).messages).toEqual([]);
    } finally {
      rmSync(bad, { force: true });
      rmSync(good, { force: true });
    }
  }, 30_000);
});
