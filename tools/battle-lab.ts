import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { measureBothSides, type TacticId, type WinrateSide } from "./winrate.ts";

interface Options {
  n: number;
  cond: number;
  seed: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { n: 300, cond: 0, seed: 1 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--n" && next !== undefined) {
      options.n = Number(next);
      index += 1;
    } else if (arg === "--cond" && next !== undefined) {
      options.cond = Number(next);
      index += 1;
    } else if (arg === "--seed" && next !== undefined) {
      options.seed = Number(next);
      index += 1;
    }
  }
  return options;
}

function side(tactic: TacticId, ability: number, cohesion: number): WinrateSide {
  return { tactic, ability, cohesion };
}

function rate(
  content: Content,
  a: WinrateSide,
  b: WinrateSide,
  n: number,
  cond: number,
  seed: number,
): number {
  return measureBothSides(content, a, b, n, cond, seed, seed + 1);
}

function pct(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const content = loadContent();
  const tactics = Object.keys(content.tactics) as TacticId[];

  process.stdout.write(
    `[원칙 1, 2] 같은 병종 구성, 전술 3×3 조합, 각 조합 진영당 ${options.n}전 (seed ${options.seed})\n`,
  );
  process.stdout.write(
    `${"A 전술".padEnd(8)}${"B 전술".padEnd(8)}${"70/100 vs 100/15".padStart(18)}${"100/80 vs 70/100".padStart(18)}\n`,
  );

  let tot1 = 0;
  let tot2 = 0;
  let worst1 = 1;
  let worst2 = 1;
  for (const ta of tactics) {
    for (const tb of tactics) {
      const w1 = rate(
        content,
        side(ta, 70, 100),
        side(tb, 100, 15),
        options.n,
        options.cond,
        options.seed,
      );
      const w2 = rate(
        content,
        side(ta, 100, 80),
        side(tb, 70, 100),
        options.n,
        options.cond,
        options.seed,
      );
      tot1 += w1;
      tot2 += w2;
      worst1 = Math.min(worst1, w1);
      worst2 = Math.min(worst2, w2);
      process.stdout.write(
        `${ta.padEnd(8)}${tb.padEnd(8)}${pct(w1).padStart(18)}${pct(w2).padStart(18)}\n`,
      );
    }
  }
  process.stdout.write(
    `평균 승률  원칙1 ${pct(tot1 / 9)} (최저 ${pct(worst1)})   원칙2 ${pct(tot2 / 9)} (최저 ${pct(worst2)})\n`,
  );

  process.stdout.write(
    `\n[전술 상성] 능력 70 연대 50, 진영당 ${options.n}전, condSd=${options.cond}\n`,
  );
  process.stdout.write(
    `${"능력 70, 연대 50".padEnd(16)}${"방벽".padStart(8)}${"쐐기".padStart(8)}${"날개".padStart(8)}\n`,
  );
  const labels: Record<TacticId, string> = {
    bulwark: "방벽",
    wedge: "쐐기",
    wings: "날개",
  };
  for (const ta of tactics) {
    const cells = tactics.map((tb) =>
      pct(rate(content, side(ta, 70, 50), side(tb, 70, 50), options.n, options.cond, options.seed)),
    );
    process.stdout.write(
      `${labels[ta].padEnd(16)}${cells[0]?.padStart(8) ?? ""}${cells[1]?.padStart(8) ?? ""}${cells[2]?.padStart(8) ?? ""}\n`,
    );
  }
}

main();
