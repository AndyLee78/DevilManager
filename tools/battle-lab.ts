import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { SiegeOptions } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import {
  buildWinrateArmy,
  contentWithCondSd,
  measureBothSides,
  type TacticId,
  type WinrateSide,
} from "./winrate.ts";

/**
 *   pnpm sim [--n 300] [--cond 0] [--seed 1]
 *   pnpm sim --siege minor|middle|major [--wall 20] [--n 300]   공성 성공률(3단계 T26)
 */

type SiegeSize = "minor" | "middle" | "major";

interface Options {
  n: number;
  cond: number;
  seed: number;
  siege?: SiegeSize;
  wall?: number;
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
    } else if (arg === "--siege" && next !== undefined) {
      if (next !== "minor" && next !== "middle" && next !== "major") {
        throw new Error(`--siege는 minor, middle, major 중 하나다: ${next}`);
      }
      options.siege = next;
      index += 1;
    } else if (arg === "--wall" && next !== undefined) {
      options.wall = Number(next);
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

const LABELS: Record<TacticId, string> = {
  bulwark: "방벽",
  wedge: "쐐기",
  wings: "날개",
  obliqueLeft: "사선좌",
  obliqueRight: "사선우",
};

/** 공성 표에 늘어놓는 성벽 수치. 기획서 13.4.1의 약소 10, 중견 20, 강국 30과 문화 보정 +10. */
const SIEGE_WALLS = [10, 20, 30, 40] as const;

/** 공격 측(b) 승률. 수비는 항상 a다(데이터 명세 9.2). */
function siegeRate(
  content: Content,
  defender: WinrateSide,
  attacker: WinrateSide,
  siege: SiegeOptions,
  n: number,
  seed: number,
): number {
  const attachCohesion = content.balance.general.attachCohesion;
  const rng = createRng(seed);
  let wins = 0;
  for (let i = 0; i < n; i += 1) {
    const r = simulateBattle(
      {
        a: buildWinrateArmy(content, defender, attachCohesion),
        b: buildWinrateArmy(content, attacker, attachCohesion),
        recordEvents: false,
        siege,
      },
      content,
      rng,
    );
    if (r.winner === "b") wins += 1;
  }
  return wins / n;
}

function siegeMain(options: Options, size: SiegeSize, content: Content): void {
  const keys = content.campaign.siege;
  const battleContent = contentWithCondSd(content, options.cond);
  const tactics = Object.keys(content.tactics) as TacticId[];
  const walls = options.wall === undefined ? [...SIEGE_WALLS] : [options.wall];
  const ability = 70;
  const cohesion = 50;
  process.stdout.write(
    `[공성 ${size}] 성문 ${keys.gateHp[size]}, 수비 전열 위협 ×${keys.defenderThrMult}, 성문 피해 비율 ${keys.gateDamageRatio}
`,
  );
  process.stdout.write(
    `양쪽 능력 ${ability} 연대 ${cohesion}, 조합마다 ${options.n}전 (seed ${options.seed}), 공격 측 성공률
`,
  );
  process.stdout.write(
    `${"공격".padEnd(6)}${"수비".padEnd(6)}${walls.map((w) => `성벽 ${w}`.padStart(9)).join("")}
`,
  );
  const totals = walls.map(() => 0);
  for (const attacker of tactics) {
    for (const defender of tactics) {
      const cells = walls.map((wall, i) => {
        const r = siegeRate(
          battleContent,
          side(defender, ability, cohesion),
          side(attacker, ability, cohesion),
          {
            gateHp: keys.gateHp[size],
            wall,
            defenderThrMult: keys.defenderThrMult,
            gateDamageRatio: keys.gateDamageRatio,
          },
          options.n,
          options.seed,
        );
        totals[i]! += r;
        return pct(r);
      });
      process.stdout.write(
        `${LABELS[attacker].padEnd(6)}${LABELS[defender].padEnd(6)}${cells.map((c) => c.padStart(9)).join("")}
`,
      );
    }
  }
  const count = tactics.length * tactics.length;
  process.stdout.write(
    `${"평균".padEnd(12)}${totals.map((t) => pct(t / count).padStart(9)).join("")}
`,
  );
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const content = loadContent();
  if (options.siege !== undefined) {
    siegeMain(options, options.siege, content);
    return;
  }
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
  const labels = LABELS;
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
