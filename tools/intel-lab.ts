import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { autoRun, INTEL_POLICIES, type FormationBasis } from "@game/autoplay";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";
import { unitAbility } from "@game/units";

/**
 * 정보 가치 측정(2단계 T24). 같은 시드의 게임을 세 방침으로 2년씩 돌려 왕국전 승률, 2년 뒤 공물,
 * 부대 평균 연대를 비교한다. 방침은 src/game/autoplay.ts의 blind, grade2, grade3이다.
 *
 *   pnpm intel-lab [--n 300] [--seasons 8] [--seed 1]
 *
 * 표는 두 벌이다.
 * - 기본: 지금 수치 그대로의 새 게임.
 * - 전력 맞춤: 실험 조건. 새 게임에서 플레이어 부대의 8능력과 연대를 왕국 부대 평균에 맞춘다.
 *   게임 수치(balance.json, campaign.json)는 바꾸지 않고, 이 도구 안에서 시작 상태만 고친다.
 *   지금 수치로는 왕국전을 거의 이기지 못해 정보의 차이가 승률에 드러나지 않기 때문이다.
 */

type Policy = (typeof INTEL_POLICIES)[number];

interface Options {
  n: number;
  seasons: number;
  seed: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { n: 300, seasons: 8, seed: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const next = argv[i + 1];
    if (next === undefined) continue;
    if (argv[i] === "--n") options.n = Number(next);
    else if (argv[i] === "--seasons") options.seasons = Number(next);
    else if (argv[i] === "--seed") options.seed = Number(next);
    else continue;
    i += 1;
  }
  return options;
}

const LABEL: Record<Policy, string> = {
  blind: "블라인드",
  grade2: "등급 2",
  grade3: "등급 3",
};

interface Row {
  battles: number;
  wins: number;
  tribute: number;
  cohesion: number;
  byBasis: Record<FormationBasis, { battles: number; wins: number }>;
  ms: number;
}

/** 실험 조건: 플레이어 부대를 왕국 부대 평균 능력·연대로 맞춘다. 이 도구 안에서만 쓴다. */
function equalize(state: GameState, content: Content): GameState {
  const next = structuredClone(state);
  const enemy = Object.values(next.kingdoms).flatMap((k) => k.units);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const targetAbility = avg(enemy.map((u) => unitAbility(u, content)));
  const targetCohesion = avg(enemy.map((u) => u.cohesion));
  for (const u of next.player.units) {
    const k = targetAbility / Math.max(1, unitAbility(u, content));
    for (const stat of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[stat] *= k;
    u.foundStat *= k;
    u.cohesion = targetCohesion;
  }
  return next;
}

function pct(wins: number, total: number): string {
  return total === 0 ? "—" : `${((wins / total) * 100).toFixed(1)}%`;
}

function measure(o: Options, content: Content, parity: boolean): Record<Policy, Row> {
  const kingdoms = new Set(content.kingdoms.map((k) => k.id));
  const rows = {} as Record<Policy, Row>;
  for (const policy of INTEL_POLICIES) {
    const row: Row = {
      battles: 0,
      wins: 0,
      tribute: 0,
      cohesion: 0,
      byBasis: {
        fixed: { battles: 0, wins: 0 },
        usualTactic: { battles: 0, wins: 0 },
        snapshot: { battles: 0, wins: 0 },
      },
      ms: 0,
    };
    const t0 = performance.now();
    for (let i = 0; i < o.n; i += 1) {
      // 3단계 T28: 잔불은 왕국에 원정하지 못하므로 흉마귀에서 시작한다(측정 조건).
      const start = atRank(newGame(o.seed + i, content), "fiend", content);
      const r = autoRun(parity ? equalize(start, content) : start, o.seasons, policy, content);
      for (const s of r.seasons) {
        for (const b of s.battles) {
          if (!kingdoms.has(b.targetId)) continue;
          row.battles += 1;
          if (b.won) row.wins += 1;
          if (b.basis !== undefined) {
            row.byBasis[b.basis].battles += 1;
            if (b.won) row.byBasis[b.basis].wins += 1;
          }
        }
      }
      const last = r.seasons[r.seasons.length - 1]!;
      row.tribute += last.tribute;
      row.cohesion += last.avgCohesion;
    }
    row.ms = performance.now() - t0;
    rows[policy] = row;
  }
  return rows;
}

function print(o: Options, rows: Record<Policy, Row>, title: string): void {
  const out = process.stdout;
  out.write(`[${title}] 시드 ${o.seed}~${o.seed + o.n - 1}, ${o.seasons}계절, 방침마다 ${o.n}판\n`);
  out.write(
    `${"방침".padEnd(8)}${"왕국전".padStart(8)}${"승률".padStart(9)}${"2년 뒤 공물".padStart(12)}${"평균 연대".padStart(10)}   배치 근거별 승률\n`,
  );
  for (const policy of INTEL_POLICIES) {
    const r = rows[policy];
    const basis = (Object.keys(r.byBasis) as FormationBasis[])
      .filter((k) => r.byBasis[k].battles > 0)
      .map((k) => `${k} ${pct(r.byBasis[k].wins, r.byBasis[k].battles)} (${r.byBasis[k].battles})`)
      .join(", ");
    out.write(
      `${LABEL[policy].padEnd(8)}${String(r.battles).padStart(9)}${pct(r.wins, r.battles).padStart(10)}${(r.tribute / o.n).toFixed(1).padStart(13)}${(r.cohesion / o.n).toFixed(1).padStart(12)}   ${basis}\n`,
    );
  }
  const rate = (p: Policy) => (rows[p].battles === 0 ? 0 : rows[p].wins / rows[p].battles);
  const ordered = rate("grade3") > rate("grade2") && rate("grade2") > rate("blind");
  out.write(
    `기대 순서(등급 3 > 등급 2 > 블라인드): ${ordered ? "맞다" : "아니다 → docs/질문.md에 기록한다"}\n`,
  );
  out.write(
    `걸린 시간: ${INTEL_POLICIES.map((p) => `${LABEL[p]} ${(rows[p].ms / 1000).toFixed(1)}s`).join(", ")}\n\n`,
  );
}

function main(): void {
  const o = parseArgs(process.argv.slice(2));
  const content = loadContent();
  process.stdout.write("정보 가치 측정 (2단계 T24)\n\n");
  print(o, measure(o, content, false), "기본");
  print(o, measure(o, content, true), "전력 맞춤(실험 조건)");
}

main();
