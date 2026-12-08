import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoSeason } from "@game/autoplay";
import { NO_FAMILY } from "@game/autoFamily";
import { armyFrom, classifyTactic } from "@game/expedition";
import { startMoraleBonus } from "@game/family";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { BEATS } from "@game/kingdomAi";
import { cultureWeights } from "@game/kingdomGen";
import { currentRank, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import type { FormationState, GameState, TacticId, UnitState } from "@game/types";
import { garrisonOf } from "@game/vassal";
import { BASE3, CANDIDATES, label, withCandidates } from "./tactic-candidates.ts";

/**
 * 실제 캠페인 군대로 종심 다시 재기(Q-037 진단 2·5).
 * 세월 넘기기(속국 위주, 병영·평의회 따름·망명)로 판을 진행하고, 정한 연차 끝마다 멈춰
 * 플레이어가 가진 부대(주둔 아님)로 배치마다 편성을 짜서(assignFormation) 독립 왕국의
 * 실제 편성(armyFrom)과 맞붙인다. 플레이어가 수비(a), 등급 오라 포함. 진행 자체는 바꾸지 않는다.
 *
 * 2. 가진 병종 수로 종심을 짤 수 있는지, 능력·연대가 제각각인 실제 군대에서도 이기는지.
 * 5. 왕국이 종심을 방벽으로 잘못 읽어 날개를 늘리는 것이 승률을 얼마나 바꾸는지.
 * 4. (--kingdom) 왕국도 제 부대로 몰아 서는 배치를 짜면 플레이어 배치의 우위가 남는지.
 *    왕국이 플레이어 배치를 알고 가장 잘 맞서는 배치를 고를 때(최선 대응)의 승률도 본다.
 *
 *   pnpm tactic-campaign [--seeds 30] [--n 40] [--years 3,6,10,15] [--autopsy obliqueLeft,wings,column]
 *                        [--player column,spread] [--kingdom column,spread]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const SEEDS = Number(arg("--seeds", "30"));
const N = Number(arg("--n", "40"));
const YEARS = arg("--years", "3,6,10,15").split(",").map(Number);
/** 해부할 배치(승부가 갈릴 만한 대진에서 이벤트 로그를 모은다). 비우면 하지 않는다. */
const AUTOPSY = arg("--autopsy", "")
  .split(",")
  .filter((x) => x !== "");
/** 진단 4: 승부가 갈릴 만한 대진에서 왕국이 기본 셋에 더해 이 배치로도 다시 짠다. 비우면 하지 않는다. */
const DIAG4 = args.includes("--kingdom");
const KINGDOM_ALT = arg("--kingdom", "")
  .split(",")
  .filter((x) => x !== "" && !x.startsWith("--"));
const SEASONS_PER_YEAR = 4;
const SORTIE = 11;
/** 승부가 갈릴 만한 대진: 기본 셋 평균 승률이 이 범위 안. */
const CONTESTED = [0.2, 0.8] as const;

const content = withCandidates(loadContent());
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;
/** 기본 셋, 사선 좌·우(게임 전술), 그리고 --player의 후보 배치. */
const PLAYER_TACTICS: readonly string[] = [
  ...BASE3,
  "obliqueLeft",
  "obliqueRight",
  ...arg("--player", "column,spread")
    .split(",")
    .filter((x) => x !== ""),
];
const KINGDOM_TACTICS: readonly string[] = [
  ...BASE3,
  "obliqueLeft",
  "obliqueRight",
  ...KINGDOM_ALT,
];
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
  /** 진단 4: [플레이어 배치][왕국이 다시 짠 배치] 플레이어 승률. 승부가 갈릴 만한 대진만. */
  alt?: Record<string, Record<string, number>>;
  /**
   * 플레이어가 그 배치를 습관으로 쓸 때 왕국 전술 확률로 본 기대 승률(Q-037 답 C 전후).
   * 전: 기본 셋만, 습관은 기본 셋 중 겹침이 큰 것으로 읽는다. 후: 다섯 전술, 사선은 반대쪽 사선이 대응.
   */
  habit?: Record<string, { beforeNone: number; before: number; afterNone: number; after: number }>;
}
interface Snap {
  year: number;
  counts: Record<string, number>;
  fit: Record<string, number>;
  cases: Case[];
}

const PHASES = ["initiativeFire", "rangedFire", "frontClash", "middle", "heal"] as const;
const PHASE_LABEL: Record<string, string> = {
  initiativeFire: "주도권사격",
  rangedFire: "사격",
  frontClash: "전열충돌",
  middle: "중열공격",
  heal: "치유",
};
interface Autopsy {
  battles: number;
  wins: number;
  reasons: Record<string, number>;
  idle: { p: number; e: number };
  enemyIdleLane: number[];
  dealt: { p: Record<string, number>; e: Record<string, number> };
  /** 배치 칸마다 선 병종(대진 수). */
  cellTroop: Record<string, Record<string, number>>;
}
const autopsy: Record<string, Autopsy> = {};
const REASON_LABEL: Record<string, string> = {
  rout: "패주",
  frontLanes: "전열레인",
  hpSum: "체력합",
  defenderTie: "수비동률",
};
function bump(m: Record<string, number>, k: string, v: number): void {
  m[k] = (m[k] ?? 0) + v;
}

/** 플레이어가 a. 이벤트 로그로 노는 부대와 단계별 피해를 모은다. */
function dissect(t: string, a: () => ArmyInput, b: () => ArmyInput, seed: number): void {
  const z = (autopsy[t] ??= {
    battles: 0,
    wins: 0,
    reasons: {},
    idle: { p: 0, e: 0 },
    enemyIdleLane: Array<number>(content.balance.grid.lanes + 1).fill(0),
    dealt: { p: {}, e: {} },
    cellTroop: {},
  });
  const rng = createRng(seed);
  for (let i = 0; i < N; i += 1) {
    const input = { a: a(), b: b(), recordEvents: true };
    const mine = new Set(input.a.units.map((u) => u.id));
    const r = simulateBattle(input, content, rng);
    z.battles += 1;
    if (r.winner === "a") z.wins += 1;
    bump(z.reasons, `${r.winner === "a" ? "승" : "패"}·${REASON_LABEL[r.reason] ?? r.reason}`, 1);
    const active = new Set<string>();
    for (const e of r.events) {
      if (e.t === "hit") {
        bump(z.dealt[mine.has(e.src) ? "p" : "e"], e.phase, e.amount);
        active.add(e.src);
      } else if (e.t === "heal" && e.amount > 0) {
        bump(z.dealt[mine.has(e.src) ? "p" : "e"], "heal", e.amount);
        active.add(e.src);
      }
    }
    for (const u of input.a.units) if (!active.has(u.id)) z.idle.p += 1;
    for (const u of input.b.units) {
      if (active.has(u.id)) continue;
      z.idle.e += 1;
      z.enemyIdleLane[Number(u.cell.slice(1))]! += 1;
    }
  }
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
  const s = BASE3.reduce((a, t) => a + w[t], 0);
  return Object.fromEntries(BASE3.map((t) => [t, w[t] / s])) as Record<TacticId, number>;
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
  const formations: Record<string, Partial<Record<string, string>>> = {};
  const fstate: Record<string, FormationState> = {};
  const fit: Record<string, number> = {};
  for (const t of PLAYER_TACTICS) {
    const f = assignFormation(pool, t as TacticId, content);
    const byId = new Map(pool.map((u) => [u.id, u]));
    const slots = (content.tactics as Record<string, { cell: string; troop: string }[]>)[t]!;
    formations[t] = f.cells;
    fstate[t] = f;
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
    const avg = BASE3.reduce((a, t) => a + wr[t]!, 0) / BASE3.length;
    if (avg >= CONTESTED[0] && avg <= CONTESTED[1]) {
      for (const t of AUTOPSY) {
        dissect(t, player[t]!, enemy, (s += 1));
        const byId = new Map(pool.map((u) => [u.id, u.troop]));
        const z = autopsy[t]!;
        for (const [cell, uid] of Object.entries(formations[t]!)) {
          bump((z.cellTroop[cell] ??= {}), byId.get(uid ?? "") ?? "?", 1);
        }
      }
    }
    let alt: Case["alt"];
    if (DIAG4 && avg >= CONTESTED[0] && avg <= CONTESTED[1]) {
      alt = {};
      const kf = Object.fromEntries(
        KINGDOM_TACTICS.map((kt) => {
          const f = assignFormation(k.units, kt as TacticId, content);
          return [kt, () => armyFrom(k.units, k.generals, f, undefined, f.reserves, content)];
        }),
      );
      for (const t of PLAYER_TACTICS) {
        alt[t] = {};
        for (const kt of KINGDOM_TACTICS) alt[t][kt] = winRate(player[t]!, kf[kt]!, (s += 1));
      }
    }
    const colVs = {} as Record<TacticId, number>;
    for (const kt of BASE3) {
      const f = assignFormation(k.units, kt, content);
      colVs[kt] = winRate(
        player.column!,
        () => armyFrom(k.units, k.generals, f, undefined, f.reserves, content),
        (s += 1),
      );
    }
    const def = content.kingdoms.find((d) => d.id === id)!;
    const base = cultureWeights(def.cultures, content);
    let habit: Case["habit"];
    if (alt !== undefined) {
      habit = {};
      const cw = content.campaign.kingdomAi.counterWeight;
      const expect = (ks: readonly TacticId[], counter: TacticId | undefined, t: string) => {
        const w = Object.fromEntries(ks.map((k) => [k, base[k] + (k === counter ? cw : 0)]));
        const sum = ks.reduce((a, k) => a + w[k]!, 0);
        return ks.reduce((a, k) => a + (w[k]! / sum) * alt![t]![k]!, 0);
      };
      for (const t of PLAYER_TACTICS) {
        const used = new Set(Object.keys(fstate[t]!.cells));
        const overlap = (k: TacticId) => content.tactics[k].filter((x) => used.has(x.cell)).length;
        const read3 = BASE3.reduce((b, k) => (overlap(k) > overlap(b) ? k : b), BASE3[0]!);
        habit[t] = {
          beforeNone: expect(BASE3, undefined, t),
          before: expect(BASE3, BEATS[read3], t),
          afterNone: expect(TACTIC_IDS, undefined, t),
          after: expect(TACTIC_IDS, BEATS[classifyTactic(fstate[t]!, content)], t),
        };
      }
    }
    const plus = (habit: TacticId) => {
      const w = { ...base };
      w[BEATS[habit]] += content.campaign.kingdomAi.counterWeight;
      return probs(w);
    };
    cases.push({
      wr,
      colVs,
      weights: { none: probs(base), misread: plus("bulwark"), correct: plus("wedge") },
      ...(alt === undefined ? {} : { alt }),
      ...(habit === undefined ? {} : { habit }),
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
      (c) => c.wr.column! >= Math.max(...BASE3.map((t) => c.wr[t]!)) + 0.1,
    ).length;
    out.write(
      `${String(y).padStart(3)}년 ${String(cs.length).padStart(5)} ${PLAYER_TACTICS.map((t) => pct(mean(cs.map((c) => c.wr[t]!)))).join("")}   ${pct(better / Math.max(1, cs.length))}\n`,
    );
  }
}
const baseAvg = (c: Case) => mean(BASE3.map((t) => c.wr[t]!));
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
    mean(cs.map((c) => BASE3.reduce((a, t) => a + c.weights[k][t] * c.colVs[t], 0)));
  out.write(
    `${String(y).padStart(3)}년 ${String(cs.length).padStart(5)}  ${BASE3.map((t) => pct(mean(cs.map((c) => c.colVs[t])))).join("")}          ${pct(exp("none"))}                 ${pct(exp("misread"))}                 ${pct(exp("correct"))}\n`,
  );
}
out.write(
  `\n후보 배치: ${Object.keys(CANDIDATES)
    .filter((k) => (PLAYER_TACTICS as readonly string[]).includes(k))
    .map(label)
    .join("·")} (tools/tactic-candidates.ts)\n`,
);

if (DIAG4) {
  const cs = snaps.flatMap((x) => x.cases.filter((c) => c.alt !== undefined));
  const alts = cs.map((c) => c.alt!);
  out.write(`
진단 4: 왕국도 다시 짠다(승부가 갈릴 만한 대진 ${cs.length}개, 모든 연차, 대진마다 ${N}전)
행은 플레이어 배치, 열은 왕국이 제 부대로 다시 짠 배치. 플레이어 승률
         ${KINGDOM_TACTICS.map((t) => label(t).padStart(6)).join("")}   왕국 최선 대응: 기본 셋 중   전부 중   가장 자주 고른 대응
`);
  for (const t of PLAYER_TACTICS) {
    const worst = (ks: readonly string[]) =>
      mean(alts.map((a) => Math.min(...ks.map((k) => a[t]![k]!))));
    const pickCount: Record<string, number> = {};
    for (const a of alts) {
      const k = [...KINGDOM_TACTICS].sort((p, q) => a[t]![p]! - a[t]![q]!)[0]!;
      bump(pickCount, k, 1);
    }
    const top = Object.entries(pickCount)
      .sort((p, q) => q[1] - p[1])
      .slice(0, 2)
      .map(([k, v]) => `${label(k)} ${pct(v / alts.length).trim()}`)
      .join(", ");
    out.write(
      `${label(t).padEnd(6)}${KINGDOM_TACTICS.map((k) => pct(mean(alts.map((a) => a[t]![k]!)))).join("")}            ${pct(worst(BASE3))}        ${pct(worst(KINGDOM_TACTICS))}   ${top}
`,
    );
  }
  out.write(`
플레이어가 그 배치를 습관으로 쓸 때 기대 승률(왕국 전술 확률 = 문화 가중치 + 습관 대응 ${content.campaign.kingdomAi.counterWeight})
배치       C 전: 습관 없음  습관 읽힘   C 후: 습관 없음  습관 읽힘
`);
  for (const t of PLAYER_TACTICS) {
    const hs = cs.map((c) => c.habit![t]!);
    out.write(
      `${label(t).padEnd(8)}       ${pct(mean(hs.map((h) => h.beforeNone)))}     ${pct(mean(hs.map((h) => h.before)))}          ${pct(mean(hs.map((h) => h.afterNone)))}     ${pct(mean(hs.map((h) => h.after)))}
`,
    );
  }
  // 플레이어가 왕국 배치를 보고 고를 때(왕국 배치마다 플레이어 최선)
  out.write(
    `플레이어가 왕국 배치를 알고 가장 잘 맞서면 ${KINGDOM_TACTICS.map((k) => `${label(k)} ${pct(mean(alts.map((a) => Math.max(...PLAYER_TACTICS.map((t) => a[t]![k]!))))).trim()}`).join(" · ")}
`,
  );
}

if (AUTOPSY.length > 0) {
  out.write(`
해부: 승부가 갈릴 만한 대진, 플레이어가 그 배치로 짰을 때(대진마다 ${N}전, 모든 연차)
`);
  for (const t of AUTOPSY) {
    const z = autopsy[t];
    if (z === undefined) continue;
    const b = z.battles;
    out.write(`
■ ${label(t)}: 승률 ${pct(z.wins / b).trim()}, ${b}전
`);
    out.write(
      `  끝난 까닭: ${Object.entries(z.reasons)
        .sort((p, q) => q[1] - p[1])
        .map(([k, v]) => `${k} ${pct(v / b).trim()}`)
        .join(" · ")}
`,
    );
    out.write(
      `  노는 부대(판당): 플레이어 ${(z.idle.p / b).toFixed(1)} · 왕국 ${(z.idle.e / b).toFixed(1)}  왕국의 노는 부대 레인별 ${z.enemyIdleLane
        .slice(1)
        .map((v, i) => `L${i + 1} ${(v / b).toFixed(1)}`)
        .join(" ")}
`,
    );
    out.write(`  판당 피해·치유   ${PHASES.map((p) => PHASE_LABEL[p]!.padStart(6)).join("")}
`);
    for (const side of ["p", "e"] as const) {
      out.write(
        `  ${side === "p" ? "플레이어" : "왕국    "}       ${PHASES.map((p) => String(Math.round((z.dealt[side][p] ?? 0) / b)).padStart(7)).join("")}
`,
      );
    }
    const cells = Object.keys(z.cellTroop).sort();
    const cases = Object.values(z.cellTroop[cells[0]!] ?? {}).reduce((a, v) => a + v, 0);
    out.write(
      `  칸마다 선 병종: ${cells
        .map(
          (c) =>
            `${c} ${Object.entries(z.cellTroop[c]!)
              .sort((p, q) => q[1] - p[1])
              .map(([tr, v]) => `${TROOP_LABEL[tr] ?? tr}${Math.round((v / cases) * 100)}`)
              .join("/")}`,
        )
        .join(" · ")}
`,
    );
  }
}
