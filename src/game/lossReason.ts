import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleInput,
  CellId,
  Side,
  TroopId,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { assignFormation, TACTIC_IDS } from "./formation";
import type { TacticId } from "./types";

/**
 * 진 까닭(T175). 전투 기록만으로는 원인을 단정할 수 없어서, 진 전투를 조건 하나만 바꿔 다시 싸워 본다.
 * 교체와 권능은 넣지 않는다. 난수는 정해진 시드라 같은 전투면 같은 답이고, 판의 난수를 쓰지 않는다.
 * 적의 능력과 연대는 갈래로만 드러나고 값은 돌려주지 않는다. 승률도 화면에 보이지 않는다.
 */

/** 적만큼 채워 본 것: 연대, 능력(장군 포함), 부대 수. */
export type Lack = "cohesion" | "ability" | "numbers";
const LACKS: readonly Lack[] = ["numbers", "cohesion", "ability"];

export type LossReason =
  /** 같은 배치로 다시 싸워도 해볼 만했다. */
  | { kind: "close" }
  /** 같은 부대로 tactic이었으면 해볼 만했다. */
  | { kind: "formation"; tactic: TacticId }
  /** 어느 배치로도 어려웠다. lack은 적만큼 채웠을 때 가장 나아지는 것이다. */
  | { kind: "power"; lack?: Lack };

function mean(units: readonly UnitInput[], f: (u: UnitInput) => number): number {
  return units.reduce((s, u) => s + f(u), 0) / Math.max(1, units.length);
}

function winRate(input: BattleInput, side: Side, sims: number, content: Content): number {
  let wins = 0;
  for (let i = 0; i < sims; i += 1) {
    if (simulateBattle(input, content, createRng(i + 1)).winner === side) wins += 1;
  }
  return wins / sims;
}

/** 「기만」의 칸은 배치가 바뀌면 뜻이 없고, 권능은 지시하지 않으면 쓰이지 않으므로 뺀다. */
function bare(army: ArmyInput): ArmyInput {
  const rest = { ...army };
  delete rest.powers;
  return rest;
}

function arranged(army: ArmyInput, tactic: TacticId, content: Content): ArmyInput {
  const pool = [...army.units, ...(army.reserves ?? [])];
  const byId = new Map(pool.map((u) => [u.id, u]));
  const placed = assignFormation(
    pool.map((u) => ({
      id: u.id,
      troop: u.troop,
      cohesion: u.cohesion,
      aptitudeBonus: {},
      generalId: u.general?.id,
    })),
    tactic,
    content,
    { allowShort: true },
  );
  return {
    ...army,
    units: (Object.entries(placed.cells) as [CellId, string][]).map(([cell, id]) => ({
      ...byId.get(id)!,
      cell,
    })),
    reserves: placed.reserves.map((id) => byId.get(id)!),
  };
}

function strengthOf(u: UnitInput, content: Content): number {
  const { unitWeight, generalWeight } = content.balance.general;
  return u.general === undefined
    ? u.ability
    : u.ability * unitWeight + u.general.ability * generalWeight;
}

function stronger(u: UnitInput, by: number): UnitInput {
  const stats =
    u.stats === undefined
      ? undefined
      : Object.fromEntries(Object.entries(u.stats).map(([k, v]) => [k, v + by]));
  return { ...u, ability: u.ability + by, ...(stats === undefined ? {} : { stats }) };
}

/** 그것만 적만큼 채운 우리 군대. 이미 적만큼 있으면 없다. */
function filled(ours: ArmyInput, theirs: ArmyInput, lack: Lack, content: Content) {
  const gap = (f: (u: UnitInput) => number) => mean(theirs.units, f) - mean(ours.units, f);
  if (lack === "cohesion") {
    const by = gap((u) => u.cohesion);
    if (by <= 0) return undefined;
    const units = ours.units.map((u) => ({ ...u, cohesion: Math.min(100, u.cohesion + by) }));
    return { ...ours, units };
  }
  if (lack === "ability") {
    const by = gap((u) => strengthOf(u, content));
    if (by <= 0) return undefined;
    return { ...ours, units: ours.units.map((u) => stronger(u, by)) };
  }
  const short = theirs.units.length - ours.units.length;
  if (short <= 0 || ours.units.length === 0) return undefined;
  // 빈칸에는 그 칸의 병종이 우리 평균만큼의 힘으로 선다고 본다.
  const taken = new Set(ours.units.map((u) => u.cell));
  const ability = mean(ours.units, (u) => u.ability);
  const cohesion = mean(ours.units, (u) => u.cohesion);
  const more = content.tactics.bulwark
    .filter((s) => !taken.has(s.cell as CellId))
    .slice(0, short)
    .map(({ cell, troop }): UnitInput => ({
      id: `+${cell}`,
      troop: troop as TroopId,
      cell: cell as CellId,
      ability,
      cohesion,
    }));
  return { ...ours, units: [...ours.units, ...more] };
}

/** 조건을 하나씩 바꿔 본 승률. 측정 도구(tools/loss-lab.ts)와 lossReason이 함께 쓴다. */
export function lossTrials(input: BattleInput, side: Side, content: Content, sims: number) {
  const ours = bare(input[side]);
  const theirs = bare(input[side === "a" ? "b" : "a"]);
  const play = (army: ArmyInput) =>
    winRate(
      side === "a"
        ? { ...input, a: army, b: theirs, recordEvents: false }
        : { ...input, a: theirs, b: army, recordEvents: false },
      side,
      sims,
      content,
    );
  return {
    same: () => play(ours),
    tactic: (tactic: TacticId) => play(arranged(ours, tactic, content)),
    lack: (lack: Lack) => {
      const army = filled(ours, theirs, lack, content);
      return army === undefined ? undefined : play(army);
    },
  };
}

export function lossReason(input: BattleInput, side: Side, content: Content): LossReason {
  const { sims, winnable, gain } = content.campaign.lossReason;
  const trials = lossTrials(input, side, content, sims);
  const same = trials.same();
  if (same >= winnable) return { kind: "close" };
  const tactics = TACTIC_IDS.map((tactic) => ({ tactic, rate: trials.tactic(tactic) }));
  const best = tactics.reduce((p, q) => (q.rate > p.rate ? q : p));
  if (best.rate >= winnable) return { kind: "formation", tactic: best.tactic };
  const lacks = LACKS.map((lack) => ({ lack, rate: trials.lack(lack) ?? 0 }));
  const most = lacks.reduce((p, q) => (q.rate > p.rate ? q : p));
  return most.rate - same >= gain ? { kind: "power", lack: most.lack } : { kind: "power" };
}
