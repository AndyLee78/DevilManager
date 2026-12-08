import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoSeason } from "@game/autoplay";
import { NO_FAMILY } from "@game/autoFamily";
import { armyFrom } from "@game/expedition";
import { startMoraleBonus } from "@game/family";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { BEATS } from "@game/kingdomAi";
import { cultureWeights } from "@game/kingdomGen";
import { currentRank, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState, TacticId, UnitState } from "@game/types";
import { garrisonOf } from "@game/vassal";
import { CANDIDATES, label, withCandidates } from "./tactic-candidates.ts";

/**
 * 실제 캠페인 군대로 종심 다시 재기(Q-037 진단 2·5).
 * 세월 넘기기(속국 위주, 병영·평의회 따름·망명)로 판을 진행하고, 정한 연차 끝마다 멈춰
 * 플레이어가 가진 부대(주둔 아님)로 배치마다 편성을 짜서(assignFormation) 독립 왕국의
 * 실제 편성(armyFrom)과 맞붙인다. 플레이어가 수비(a), 등급 오라 포함. 진행 자체는 바꾸지 않는다.
 *
 * 2. 가진 병종 수로 종심을 짤 수 있는지, 능력·연대가 제각각인 실제 군대에서도 이기는지.
 * 5. 왕국이 종심을 방벽으로 잘못 읽어 날개를 늘리는 것이 승률을 얼마나 바꾸는지.
 *
 *   pnpm tactic-campaign [--seeds 30] [--n 40] [--years 3,6,10,15]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const SEEDS = Number(arg("--seeds", "30"));
const N = Number(arg("--n", "40"));
const YEARS = arg("--years", "3,6,10,15").split(",").map(Number);
const SEASONS_PER_YEAR = 4;
const SORTIE = 11;
/** 승부가 갈릴 만한 대진: 기본 셋 평균 승률이 이 범위 안. */
const CONTESTED = [0.2, 0.8] as const;

const content = withCandidates(loadContent());
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;
const PLAYER_TACTICS = [...TACTIC_IDS, "column", "spread", "oblique"] as const;
const TROOPS: readonly TroopId[] = ["shield", "priest", "archer", "cavalry"];
const TROOP_LABEL: Record<string, string> = {
  shield: "방패",
  priest: "사제",
  archer: "궁수",
  cavalry: "경기병",
};
const need = (t: string) =>
  Object.fromEntries(
    TROOPS.map((x) => [
      x,
      (content.tactics as Record<string, { troop: string }[]>)[t]!.filter((s) => s.troop === x)
        .length,
    ]),
  );

interface Case {
  wr: Record<string, number>;
  /** 종심 대 왕국이 기본 전술마다 다시 짠 편성. */
  colVs: Record<TacticId, number>;
  /** 문화 가중치로 본 왕국 전술 확률: 습관 없음, 습관 방벽(종심을 지금처럼 읽음), 습관 쐐기(방벽이 대응으로 오름). */
  weights: Record<"none" | "misread" | "correct", Record<TacticId, number>>;
}
interface Snap {
  year: number;
  counts: Record<string, number>;
  fit: Record<string, number>;
  cases: Case[];
}

function winRate(a: () => ArmyInput, b: () => ArmyInput, seed: number): number {
  const rng = createRng(seed);
  let w = 0;
  for (let i = 0; i < N; i += 1) {
    if (simulateBattle({ a: a(), b: b(), recordEvents: false }, content, rng).winner === "a")
      w += 1;
  }
  return w / N;
}

function probs(w: Record<TacticId, number>): Record<TacticId, number> {
  const s = TACTIC_IDS.reduce((a, t) => a + w[t], 0);
  return Object.fromEntries(TACTIC_IDS.map((t) => [t, w[t] / s])) as Record<TacticId, number>;
}

function snapshot(state: GameState, year: number, seed: number): Snap | undefined {
  // 원정 중인 부대도 넣는다(연차 끝에 원정이 나가 있어도 그 군대로 짤 수 있는 배치를 본다).
  const pool: UnitState[] = state.player.units.filter((u) => garrisonOf(state, u.id) === undefined);
  if (pool.length < SORTIE) return undefined;
  const counts = Object.fromEntries(
    TROOPS.map((t) => [t, pool.filter((u) => u.troop === t).length]),
  );
  const bonus = startMoraleBonus(state, currentRank(state, content).moraleBonus, content);
  const player: Record<string, () => ArmyInput> = {};
  const fit: Record<string, number> = {};
  for (const t of PLAYER_TACTICS) {
    const f = assignFormation(pool, t as TacticId, content);
    const byId = new Map(pool.map((u) => [u.id, u]));
    const slots = (content.tactics as Record<string, { cell: string; troop: string }[]>)[t]!;
    fit[t] = slots.filter(
      (s) => byId.get(f.cells[s.cell as never] ?? "")?.troop === s.troop,
    ).length;
    player[t] = () =>
      withRankBonus(
        armyFrom(state.player.units, state.player.generals, f, undefined, f.reserves, content),
        bonus,
      );
  }
  const cases: Case[] = [];
  let s = seed * 100_000 + year * 1000;
  for (const [id, k] of Object.entries(state.kingdoms)) {
    if (state.territories[id] !== undefined) continue;
    if (Object.keys(k.formation.cells).length < SORTIE) continue;
    const enemy = () =>
      armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
    const wr: Record<string, number> = {};
    for (const t of PLAYER_TACTICS) wr[t] = winRate(player[t]!, enemy, (s += 1));
    const colVs = {} as Record<TacticId, number>;
    for (const kt of TACTIC_IDS) {
      const f = assignFormation(k.units, kt, content);
      colVs[kt] = winRate(
        player.column!,
        () => armyFrom(k.units, k.generals, f, undefined, f.reserves, content),
        (s += 1),
      );
    }
    const def = content.kingdoms.find((d) => d.id === id)!;
    const base = cultureWeights(def.cultures, content);
    const plus = (habit: TacticId) => {
      const w = { ...base };
      w[BEATS[habit]] += content.campaign.kingdomAi.counterWeight;
      return probs(w);
    };
    cases.push({
      wr,
      colVs,
      weights: { none: probs(base), misread: plus("bulwark"), correct: plus("wedge") },
    });
  }
  return { year, counts, fit, cases };
}

const snaps: Snap[] = [];
const last = Math.max(...YEARS);
const t0 = Date.now();
for (let seed = 1; seed <= SEEDS; seed += 1) {
  let state = newGame(seed, content);
  delete state.prologue;
  for (let season = 1; season <= last * SEASONS_PER_YEAR; season += 1) {
    state = autoSeason(state, "conquestVassal", content, NO_FAMILY, WORLD).state;
    if (season % SEASONS_PER_YEAR === 0 && YEARS.includes(season / SEASONS_PER_YEAR)) {
      const snap = snapshot(state, season / SEASONS_PER_YEAR, seed);
      if (snap !== undefined) snaps.push(snap);
    }
  }
  process.stderr.write(`  시드 ${seed}/${SEEDS} (${Math.round((Date.now() - t0) / 1000)}s)\n`);
}

const out = process.stdout;
const pct = (v: number) => `${Math.round(v * 100)}%`.padStart(6);
const mean = (xs: number[]) => (xs.length === 0 ? NaN : xs.reduce((a, x) => a + x, 0) / xs.length);
out.write(
  `실제 캠페인 군대로 다시 재기(Q-037 진단 2·5): 시드 ${SEEDS}판, 연차 끝 ${YEARS.join("·")}년, 대진마다 ${N}전\n`,
);
out.write(
  `속국 위주·병영·평의회 따름·망명, 가문 방치. 플레이어 수비(a), 상대는 독립 왕국의 실제 편성\n`,
);

out.write(`\n가진 병종(주둔 아닌 부대, 판 평균)과 배치마다 제 병종이 선 칸(11칸 중)\n`);
out.write(
  `연차   판   ${TROOPS.map((t) => TROOP_LABEL[t]!.padStart(5)).join("")}   종심 가능  ${PLAYER_TACTICS.map((t) => label(t).padStart(5)).join("")}\n`,
);
const colNeed = need("column");
for (const y of YEARS) {
  const ss = snaps.filter((x) => x.year === y);
  const able = ss.filter((x) => TROOPS.every((t) => x.counts[t]! >= colNeed[t]!)).length;
  out.write(
    `${String(y).padStart(3)}년 ${String(ss.length).padStart(4)}  ${TROOPS.map((t) =>
      mean(ss.map((x) => x.counts[t]!))
        .toFixed(1)
        .padStart(5),
    ).join("")}   ${pct(able / Math.max(1, ss.length))}    ${PLAYER_TACTICS.map((t) =>
      mean(ss.map((x) => x.fit[t]!))
        .toFixed(1)
        .padStart(5),
    ).join("")}\n`,
  );
}

function table(title: string, pick: (c: Case) => boolean): void {
  out.write(`\n${title}\n`);
  out.write(
    `연차  대진  ${PLAYER_TACTICS.map((t) => label(t).padStart(6)).join("")}   종심이 기본 셋 최고보다 10%p 이상 높은 대진\n`,
  );
  for (const y of YEARS) {
    const cs = snaps.filter((x) => x.year === y).flatMap((x) => x.cases.filter(pick));
    const better = cs.filter(
      (c) => c.wr.column! >= Math.max(...TACTIC_IDS.map((t) => c.wr[t]!)) + 0.1,
    ).length;
    out.write(
      `${String(y).padStart(3)}년 ${String(cs.length).padStart(5)} ${PLAYER_TACTICS.map((t) => pct(mean(cs.map((c) => c.wr[t]!)))).join("")}   ${pct(better / Math.max(1, cs.length))}\n`,
    );
  }
}
const baseAvg = (c: Case) => mean(TACTIC_IDS.map((t) => c.wr[t]!));
table("플레이어 승률: 독립 왕국 모두", () => true);
table(
  `플레이어 승률: 승부가 갈릴 만한 대진(기본 셋 평균 승률 ${CONTESTED[0] * 100}~${CONTESTED[1] * 100}%)`,
  (c) => baseAvg(c) >= CONTESTED[0] && baseAvg(c) <= CONTESTED[1],
);

out.write(`\n진단 5: 종심 대 왕국이 기본 전술마다 다시 짠 편성(승부가 갈릴 만한 대진)\n`);
out.write(
  `연차  대진  종심 대 방벽  쐐기  날개   기대 승률: 습관 없음  지금(방벽으로 읽음→날개↑)  바로 읽으면(→방벽↑)\n`,
);
for (const y of YEARS) {
  const cs = snaps
    .filter((x) => x.year === y)
    .flatMap((x) =>
      x.cases.filter((c) => baseAvg(c) >= CONTESTED[0] && baseAvg(c) <= CONTESTED[1]),
    );
  const exp = (k: keyof Case["weights"]) =>
    mean(cs.map((c) => TACTIC_IDS.reduce((a, t) => a + c.weights[k][t] * c.colVs[t], 0)));
  out.write(
    `${String(y).padStart(3)}년 ${String(cs.length).padStart(5)}  ${TACTIC_IDS.map((t) => pct(mean(cs.map((c) => c.colVs[t])))).join("")}          ${pct(exp("none"))}                 ${pct(exp("misread"))}                 ${pct(exp("correct"))}\n`,
  );
}
out.write(
  `\n후보 배치: ${Object.keys(CANDIDATES)
    .filter((k) => (PLAYER_TACTICS as readonly string[]).includes(k))
    .map(label)
    .join("·")} (tools/tactic-candidates.ts)\n`,
);
