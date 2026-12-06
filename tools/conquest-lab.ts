import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { autoRun, CONQUEST_POLICIES, type AutoRunResult } from "@game/autoplay";
import { seasonSettleTotal } from "@game/forecast";
import { rankDef } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Clock, GameState, RankId } from "@game/types";
import { unitAbility } from "@game/units";

/**
 * 점령 측정(3단계 T36). 같은 시드의 새 게임을 세 점령 방침으로 6년(24계절)씩 돌린다.
 * 방침은 src/game/autoplay.ts의 conquestRuin, conquestVassal, vassalNeglect다.
 *
 *   pnpm conquest-lab [--n 300] [--seasons 24] [--seed 1]
 *
 * 표는 두 벌이다(intel-lab과 같은 방식).
 * - 기본: 지금 수치 그대로의 새 게임.
 * - 전력 맞춤: 실험 조건. 새 게임에서 플레이어 부대의 8능력과 연대를 왕국 부대 평균에 맞춘다.
 *   게임 수치는 바꾸지 않고, 이 도구 안에서 시작 상태만 고친다.
 *
 * 측정
 * - 방침별 경제: 6년 차 공물, 마지막 상태의 계절 순수입(정산 예상), 반란 횟수, 위협도.
 * - 공성 난이도: 야전 뒤 남은 부대 수(플레이어 원정 부대, 왕국 전 부대) 구간별 공성 성공률.
 * - 진행 속도: 흉마귀·악마에 오른 시점의 분포. 기획서 21장 시기 초안(흉마귀 1년 차 말, 악마 5년 차)과 비교.
 * - 장군 공백: 현역 장군이 등급의 장군 슬롯보다 적은 계절의 비율.
 *
 * 검증 문장(작업 지시서 3단계)
 * 1. 「멸망은 돈에서 앞서고, 속국은 손이 많이 간다.」 멸망 위주의 공물 > 속국 위주의 공물.
 * 2. 「야전을 크게 이길수록 공성이 쉽다.」 (플레이어 − 왕국) 남은 부대 차와 공성 성공이 양의 상관.
 * 거짓이거나 등급 시점이 1년 넘게 어긋나면 docs/질문.md에 기록한다(실패로 끝내지 않는다).
 */

type Policy = (typeof CONQUEST_POLICIES)[number];

interface Options {
  n: number;
  seasons: number;
  seed: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { n: 300, seasons: 24, seed: 1 };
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
  conquestRuin: "멸망 위주",
  conquestVassal: "속국 위주",
  vassalNeglect: "속국 방치",
};

/** 기획서 21장 시기 초안: 그 등급에 오르는 시점(시작부터 흐른 햇수). 흉마귀 1년 차 말, 악마 5년 차 초. */
const RANK_TARGET: Partial<Record<RankId, number>> = { fiend: 1, demon: 4 };
const TIMED_RANKS = ["fiend", "demon"] as const;
/** 시기표와 이만큼(년) 넘게 어긋나면 질문으로 남긴다. */
const TOLERANCE_YEARS = 1;

interface SiegeRecord {
  playerLeft: number;
  kingdomLeft: number;
  won: boolean;
}

interface Row {
  tribute: number;
  net: number;
  rebels: number;
  threat: number;
  ruined: number;
  vassals: number;
  kingdomBattles: number;
  kingdomWins: number;
  sieges: SiegeRecord[];
  /** 등급마다 오른 시점(흐른 햇수). 못 오르면 없음. */
  reached: Record<(typeof TIMED_RANKS)[number], number[]>;
  emptySlotSeasons: number;
  seasons: number;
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

/** 그 계절이 끝난 시점까지 흐른 햇수. */
function elapsed(start: Clock, c: Clock): number {
  return c.year - start.year + (c.season + 1 - start.season) / 4;
}

function collect(
  row: Row,
  start: GameState,
  r: AutoRunResult,
  kingdoms: ReadonlySet<string>,
  content: Content,
): void {
  const last = r.seasons[r.seasons.length - 1]!;
  row.tribute += last.tribute;
  row.net += seasonSettleTotal(r.state, content);
  row.threat += last.threat;
  row.ruined += last.territories.filter((t) => t.status === "ruined").length;
  row.vassals += last.territories.filter((t) => t.status === "vassal").length;
  for (const s of r.seasons) {
    row.rebels += s.rebels.length;
    row.seasons += 1;
    if (s.roster.active < rankDef(s.rank, content).generalSlots) row.emptySlotSeasons += 1;
    for (const b of s.battles) {
      if (b.siege !== undefined) {
        row.sieges.push({ ...b.siege, won: b.won });
        continue;
      }
      if (!kingdoms.has(b.targetId)) continue;
      row.kingdomBattles += 1;
      if (b.won) row.kingdomWins += 1;
    }
  }
  for (const rank of TIMED_RANKS) {
    const up = r.rankUps.find((u) => u.rank === rank);
    if (up !== undefined) row.reached[rank].push(elapsed(start.clock, up.clock));
    else if (start.lord.rank === rank) row.reached[rank].push(0);
  }
}

function measure(o: Options, content: Content, parity: boolean): Record<Policy, Row> {
  const kingdoms = new Set(content.kingdoms.map((k) => k.id));
  const rows = {} as Record<Policy, Row>;
  for (const policy of CONQUEST_POLICIES) {
    const row: Row = {
      tribute: 0,
      net: 0,
      rebels: 0,
      threat: 0,
      ruined: 0,
      vassals: 0,
      kingdomBattles: 0,
      kingdomWins: 0,
      sieges: [],
      reached: { fiend: [], demon: [] },
      emptySlotSeasons: 0,
      seasons: 0,
      ms: 0,
    };
    const t0 = performance.now();
    for (let i = 0; i < o.n; i += 1) {
      const fresh = newGame(o.seed + i, content);
      const start = parity ? equalize(fresh, content) : fresh;
      collect(row, start, autoRun(start, o.seasons, policy, content), kingdoms, content);
    }
    row.ms = performance.now() - t0;
    rows[policy] = row;
  }
  return rows;
}

function pct(a: number, b: number): string {
  return b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`;
}

function quantile(sorted: readonly number[], q: number): number | undefined {
  if (sorted.length === 0) return undefined;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function years(x: number | undefined): string {
  return x === undefined ? "—" : `${x.toFixed(2)}년`;
}

/** 피어슨 상관계수. 분산이 0이면 undefined. */
function correlation(xs: readonly number[], ys: readonly number[]): number | undefined {
  const n = xs.length;
  if (n < 2) return undefined;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? undefined : sxy / Math.sqrt(sxx * syy);
}

/** 남은 부대 수 구간. */
const BANDS: readonly [number, number][] = [
  [0, 5],
  [6, 8],
  [9, 11],
  [12, 99],
];

function bandLabel([lo, hi]: [number, number]): string {
  return hi >= 99 ? `${lo}+` : `${lo}~${hi}`;
}

function inBand(x: number, [lo, hi]: [number, number]): boolean {
  return x >= lo && x <= hi;
}

/** 상관을 잴 수 없는 까닭. */
function noSpread(sieges: readonly SiegeRecord[]): string {
  if (sieges.length === 0) return "공성 표본 없음";
  if (sieges.every((s) => s.won)) return `공성 ${sieges.length}회가 모두 성공`;
  if (sieges.every((s) => !s.won)) return `공성 ${sieges.length}회가 모두 실패`;
  return "남은 부대 차가 모두 같음";
}

interface Verdicts {
  ruinRicher: boolean;
  siegeEasier: boolean | undefined;
  rankOff: string[];
}

function print(o: Options, rows: Record<Policy, Row>, title: string): Verdicts {
  const out = process.stdout;
  const n = o.n;
  out.write(`[${title}] 시드 ${o.seed}~${o.seed + n - 1}, ${o.seasons}계절, 방침마다 ${n}판\n\n`);

  out.write("방침별 경제 (판 평균, 마지막 계절 기준)\n");
  out.write(
    `${"방침".padEnd(7)}${"공물".padStart(9)}${"계절 순수입".padStart(11)}${"반란".padStart(7)}${"위협도".padStart(7)}${"멸망".padStart(7)}${"속국".padStart(7)}${"왕국 야전".padStart(9)}${"야전 승률".padStart(9)}\n`,
  );
  for (const p of CONQUEST_POLICIES) {
    const r = rows[p];
    out.write(
      `${LABEL[p].padEnd(7)}${(r.tribute / n).toFixed(1).padStart(10)}${(r.net / n).toFixed(1).padStart(14)}${(r.rebels / n).toFixed(2).padStart(8)}${(r.threat / n).toFixed(1).padStart(9)}${(r.ruined / n).toFixed(2).padStart(8)}${(r.vassals / n).toFixed(2).padStart(8)}${String(r.kingdomBattles).padStart(10)}${pct(r.kingdomWins, r.kingdomBattles).padStart(11)}\n`,
    );
  }

  const sieges = CONQUEST_POLICIES.flatMap((p) => rows[p].sieges);
  out.write(`\n공성 난이도 (세 방침 합계 ${sieges.length}회). 칸: 성공률 (횟수)\n`);
  // 성문 내구도(campaign.siege.gateHp)를 맞추는 기준(Q-023 (3), 5단계 T51·T60).
  out.write(
    `공성 성공률 전체: ${sieges.length === 0 ? "—" : pct(sieges.filter((s) => s.won).length, sieges.length)}\n`,
  );
  out.write(
    `${"플레이어 \\ 왕국".padEnd(14)}${BANDS.map((b) => bandLabel(b).padStart(14)).join("")}\n`,
  );
  for (const pb of BANDS) {
    const cells = BANDS.map((kb) => {
      const xs = sieges.filter((s) => inBand(s.playerLeft, pb) && inBand(s.kingdomLeft, kb));
      return xs.length === 0
        ? "—".padStart(14)
        : `${pct(xs.filter((s) => s.won).length, xs.length)} (${xs.length})`.padStart(14);
    }).join("");
    out.write(`${bandLabel(pb).padEnd(14)}${cells}\n`);
  }
  const diff = sieges.map((s) => s.playerLeft - s.kingdomLeft);
  const corr = correlation(
    diff,
    sieges.map((s) => (s.won ? 1 : 0)),
  );
  out.write(
    `남은 부대 차(플레이어 − 왕국)와 공성 성공의 상관: ${corr === undefined ? "—" : corr.toFixed(3)}\n`,
  );

  out.write("\n진행 속도 (그 등급에 오른 시점, 시작부터 흐른 햇수)\n");
  out.write(
    `${"방침".padEnd(7)}${"등급".padEnd(6)}${"도달".padStart(8)}${"10%".padStart(9)}${"중앙값".padStart(9)}${"90%".padStart(9)}${"시기표".padStart(9)}\n`,
  );
  const rankOff: string[] = [];
  for (const p of CONQUEST_POLICIES) {
    for (const rank of TIMED_RANKS) {
      const xs = [...rows[p].reached[rank]].sort((a, b) => a - b);
      // 못 오른 판은 무한대로 보고 중앙값을 잡는다.
      const all = [...xs, ...Array<number>(n - xs.length).fill(Infinity)];
      const median = quantile(all, 0.5);
      const target = RANK_TARGET[rank]!;
      const label = `${LABEL[p]} ${rank}`;
      if (median === undefined || !(Math.abs(median - target) <= TOLERANCE_YEARS)) {
        rankOff.push(
          `${label}: 중앙값 ${median === Infinity ? `${o.seasons / 4}년 안에 못 오름` : years(median)}, 시기표 ${years(target)}`,
        );
      }
      const show = (x: number | undefined) => (x === Infinity ? "못 오름" : years(x));
      out.write(
        `${LABEL[p].padEnd(7)}${rank.padEnd(6)}${pct(xs.length, n).padStart(8)}${show(quantile(all, 0.1)).padStart(9)}${show(median).padStart(9)}${show(quantile(all, 0.9)).padStart(9)}${years(target).padStart(9)}\n`,
      );
    }
  }

  out.write("\n장군 공백 (현역 장군 < 장군 슬롯인 계절의 비율)\n");
  for (const p of CONQUEST_POLICIES) {
    const r = rows[p];
    out.write(`${LABEL[p].padEnd(7)}${pct(r.emptySlotSeasons, r.seasons).padStart(8)}\n`);
  }

  const ruinRicher = rows.conquestRuin.tribute > rows.conquestVassal.tribute;
  const siegeEasier = corr === undefined ? undefined : corr > 0;
  out.write("\n검증 문장\n");
  out.write(
    `1. 멸망 위주 공물(${(rows.conquestRuin.tribute / n).toFixed(1)}) > 속국 위주 공물(${(rows.conquestVassal.tribute / n).toFixed(1)}): ${ruinRicher ? "맞다" : "아니다 → docs/질문.md"}\n`,
  );
  out.write(
    `2. 야전을 크게 이길수록 공성이 쉽다(상관 > 0): ${siegeEasier === undefined ? `판정 불가(${noSpread(sieges)}) → docs/질문.md` : siegeEasier ? "맞다" : "아니다 → docs/질문.md"}\n`,
  );
  out.write(
    `등급 시점(시기표 ±${TOLERANCE_YEARS}년): ${rankOff.length === 0 ? "맞다" : `어긋남 ${rankOff.length}건 → docs/질문.md`}\n`,
  );
  for (const line of rankOff) out.write(`  - ${line}\n`);
  out.write(
    `걸린 시간: ${CONQUEST_POLICIES.map((p) => `${LABEL[p]} ${(rows[p].ms / 1000).toFixed(1)}s`).join(", ")}\n\n`,
  );
  return { ruinRicher, siegeEasier, rankOff };
}

function main(): void {
  const o = parseArgs(process.argv.slice(2));
  const content = loadContent();
  process.stdout.write("점령 측정 (3단계 T36)\n\n");
  print(o, measure(o, content, false), "기본");
  print(o, measure(o, content, true), "전력 맞춤(실험 조건)");
}

main();
