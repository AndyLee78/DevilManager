import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, SiegeOptions } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { defendersAt } from "@game/defense";
import { armyFrom } from "@game/expedition";
import { startMoraleBonus } from "@game/family";
import { assignFormation } from "@game/formation";
import { heroArmy, homeSiege } from "@game/heroes";
import { currentRank, withRankBonus } from "@game/levels";
import { parseSave } from "@game/save";
import { unitPower } from "@game/units";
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
 *   pnpm sim --hero 1 [--ability 90] [--cohesion 68] [--n 300]   용사와의 방어 승률(T117)
 *   pnpm sim --hero 1 --saves 폴더 [--n 1500]   같은 표를 저장 파일의 군대로(finale-lab --saves가 남긴 hero 저장)
 */

type SiegeSize = "minor" | "middle" | "major";

interface Options {
  n: number;
  cond: number;
  seed: number;
  siege?: SiegeSize;
  wall?: number;
  hero?: boolean;
  saves?: string;
  /** 용사를 막는 우리 부대. 기본값은 위협도 60을 넘긴 자동 진행의 평균이다(2026-12-27). */
  ability: number;
  cohesion: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { n: 300, cond: 0, seed: 1, ability: 80, cohesion: 70 };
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
    } else if (arg === "--hero" && next !== undefined) {
      options.hero = next !== "0";
      index += 1;
    } else if (arg === "--saves" && next !== undefined) {
      options.saves = next;
      index += 1;
    } else if (arg === "--ability" && next !== undefined) {
      options.ability = Number(next);
      index += 1;
    } else if (arg === "--cohesion" && next !== undefined) {
      options.cohesion = Number(next);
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

// ── 용사(T117) ───────────────────────────────────────────────

/** 출전 부대 수(기획서 6장). */
const SORTIE = 11;
const HERO_HP = [1, 1.5, 2, 2.5, 3] as const;
const HERO_WALLS = [0, 10, 20, 30, 40] as const;
const LANES = [1, 2, 3, 4, 5, 6, 7] as const;

/** 용사와 겹친 부대를 같은 열의 가장 가까운 빈칸으로 옮긴다. 같은 열이 차면 다른 열로 간다. */
function avoidCells(army: ArmyInput, foe: ReadonlySet<CellId>): ArmyInput {
  const taken = new Set<CellId>([...foe, ...army.units.map((u) => u.cell)]);
  const units = army.units.map((u) => {
    if (!foe.has(u.cell)) return u;
    const lane = Number(u.cell.slice(1));
    const near = [...LANES].sort((x, y) => Math.abs(x - lane) - Math.abs(y - lane));
    const rows = [u.cell.slice(0, 1), "M", "B", "F"];
    const cell = rows
      .flatMap((row) => near.map((l) => `${row}${l}` as CellId))
      .find((c) => !taken.has(c))!;
    taken.add(cell);
    return { ...u, cell };
  });
  return { ...army, units };
}

/** 저장 파일의 군대: 막으러 나올 수 있는 부대 가운데 전력이 센 부대로 짠 방벽. */
function savedArmies(dir: string, content: Content): ArmyInput[] {
  const picks = SORTIE + content.balance.substitution.maxReserves;
  return readdirSync(dir)
    .filter((f) => f.includes("hero"))
    .flatMap((f) => {
      const r = parseSave(readFileSync(join(dir, f), "utf8"), content);
      if (!r.ok) throw new Error(`${f}: ${r.error}`);
      const units = defendersAt(r.state)
        .sort((a, b) => unitPower(b, content) - unitPower(a, content))
        .slice(0, picks);
      if (units.length < SORTIE) return [];
      const f0 = assignFormation(units, "bulwark", content);
      return withRankBonus(
        armyFrom(units, r.state.player.generals, f0, undefined, f0.reserves, content),
        startMoraleBonus(r.state, currentRank(r.state, content).moraleBonus, content),
      );
    });
}

/** 데이터의 두 파티, 배치, 인원을 고루 섞어 겹친 방벽과 피한 방벽의 승률을 잰다. armies를 돌아가며 쓴다. */
function heroRates(
  base: Content,
  armies: readonly ArmyInput[],
  o: { hpMult: number; wall: number; n: number; seed: number },
): { overlap: number; avoid: number } {
  const heroRaid = { ...base.campaign.heroRaid, hpMult: o.hpMult };
  const content: Content = { ...base, campaign: { ...base.campaign, heroRaid } };
  const siege = homeSiege(o.wall, content);
  const wins = { overlap: 0, avoid: 0 };
  for (let i = 0; i < o.n; i += 1) {
    const rng = createRng(o.seed).fork(`hero:${i}`);
    const party = heroRaid.parties[rng.int(0, heroRaid.parties.length - 1)]!;
    const layout = heroRaid.layouts[rng.int(0, heroRaid.layouts.length - 1)]!;
    const members = [...party.members];
    const size = rng.int(heroRaid.size[0], heroRaid.size[1]);
    while (members.length > size) members.splice(rng.int(0, members.length - 1), 1);
    const cells = Object.fromEntries(members.map((m) => [layout[m.job], m.id]));
    const b = heroArmy({ party: party.id, phase: "invading", cells }, content);
    const foe = new Set(b.units.map((u) => u.cell));
    const ours = armies[i % armies.length]!;
    for (const [key, a] of [
      ["overlap", ours],
      ["avoid", avoidCells(ours, foe)],
    ] as const) {
      const r = simulateBattle({ a, b, siege, recordEvents: false }, content, rng.fork(key));
      if (r.winner === "a") wins[key] += 1;
    }
  }
  return { overlap: wins.overlap / o.n, avoid: wins.avoid / o.n };
}

function heroMain(options: Options, content: Content): void {
  const { n, seed, ability, cohesion, saves } = options;
  const armies =
    saves === undefined
      ? [
          buildWinrateArmy(
            content,
            side("bulwark", ability, cohesion),
            content.balance.general.attachCohesion,
          ),
        ]
      : savedArmies(saves, content);
  if (armies.length === 0) throw new Error(`hero 저장이 없다: ${saves}`);
  const who = saves === undefined ? `능력 ${ability} 연대 ${cohesion}` : `저장 ${armies.length}개`;
  const now = content.campaign.heroRaid.hpMult;
  process.stdout.write(
    `[용사] 우리 ${who}, 칸마다 ${n}전 (seed ${seed}), 우리 승률: 겹친 방벽 / 피한 방벽\n`,
  );
  const walls = options.wall === undefined ? HERO_WALLS : [options.wall];
  process.stdout.write(
    `${"체력 배율".padEnd(8)}${walls.map((w) => `성벽 ${w}`.padStart(12)).join("")}\n`,
  );
  for (const hpMult of HERO_HP) {
    const row = walls.map((wall) => {
      const r = heroRates(content, armies, { hpMult, wall, n, seed });
      return `${pct(r.overlap)} / ${pct(r.avoid)}`.padStart(14);
    });
    process.stdout.write(
      `${`${hpMult}${hpMult === now ? " (지금)" : ""}`.padEnd(10)}${row.join("")}\n`,
    );
  }
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const content = loadContent();
  if (options.hero === true) {
    heroMain(options, content);
    return;
  }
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
