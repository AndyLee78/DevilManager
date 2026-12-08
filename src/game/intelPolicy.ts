import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { armyFrom, battleExpedition } from "./expedition";
import { assignFormation, MIRROR_TACTIC, TACTIC_IDS } from "./formation";
import { BEATS } from "./kingdomAi";
import { startMoraleBonus } from "./family";
import { currentRank, withRankBonus } from "./levels";
import type { Band, FormationState, GameState, ReportL3, TacticId, UnitState } from "./types";
import { unitAbility } from "./units";

/**
 * 정보 가치 측정(2단계 T24)의 배치 고르기. 모두 플레이어가 가진 리포트만 읽는다.
 * 왕국의 실제 편성(KingdomState)은 읽지 않는다.
 */

/** 등급 3 후보 하나를 평가할 때 돌리는 모의 전투 수. */
export const SIM_PER_CANDIDATE = 8;

export interface Candidate {
  tactic: TacticId;
  mirrored: boolean;
  formation: FormationState;
}

function mid(band: Band): number {
  return (band[0] + band[1]) / 2;
}

/** 레인 n을 8 − n으로 뒤집은 칸. 열(F/M/B)은 그대로. */
function mirrorCell(cell: CellId): CellId {
  const lane = Number(cell.slice(1));
  return `${cell[0]}${8 - lane}` as CellId;
}

export function mirrorFormation(f: FormationState): FormationState {
  const cells: Partial<Record<CellId, string>> = {};
  for (const [cell, id] of Object.entries(f.cells) as [CellId, string][]) {
    cells[mirrorCell(cell)] = id;
  }
  return { cells, reserves: [...f.reserves] };
}

/** 원정에 나온 부대(출전 + 예비)로 전술 배치를 만든다. */
export function tacticFormation(
  state: GameState,
  tactic: TacticId,
  content: Content,
): FormationState {
  const exp = battleExpedition(state)!;
  const pool = new Set([...exp.units, ...exp.reserves]);
  const units = state.player.units.filter((u) => pool.has(u.id));
  return assignFormation(units, tactic, content);
}

/** 등급 2 이상 사진의 「자주 쓰는 전술」을 이기는 전술. 없으면 undefined. */
export function counterTactic(state: GameState, kingdomId: string): TacticId | undefined {
  const r = state.intel[kingdomId];
  if (r === undefined || r.takenLevel < 2) return undefined;
  const snap = r.snapshot;
  return "usualTactic" in snap ? BEATS[snap.usualTactic] : undefined;
}

/**
 * 등급 3 사진에서 적 군대를 어림한다. 칸과 병종, 장군 유무는 사진대로다.
 * 부대 능력은 사진에 없으므로 우리 원정 부대의 평균으로, 연대와 장군 능력은 구간의 가운데로 둔다.
 * 예비대는 병종을 모르므로 넣지 않는다.
 */
export function estimateEnemy(snap: ReportL3, ourAbility: number): ArmyInput {
  const cohesionByName = new Map(snap.units.map((u) => [u.name, mid(u.cohesionBand)]));
  const generalAbilities = snap.generals.map((g) => mid(g.abilityBand));
  const fallbackCohesion =
    snap.units.length === 0
      ? 0
      : snap.units.reduce((s, u) => s + mid(u.cohesionBand), 0) / snap.units.length;
  let g = 0;
  const units: UnitInput[] = [];
  for (const [cell, c] of Object.entries(snap.cells) as [
    CellId,
    NonNullable<ReportL3["cells"][CellId]>,
  ][]) {
    const general =
      c.hasGeneral && g < generalAbilities.length
        ? { id: `est-g${g}`, ability: generalAbilities[g++]! }
        : undefined;
    units.push({
      id: `est-${cell}`,
      troop: c.troop,
      cell,
      ability: ourAbility,
      cohesion: cohesionByName.get(c.unitName) ?? fallbackCohesion,
      ...(general === undefined ? {} : { general }),
    });
  }
  return { units };
}

function averageAbility(units: readonly UnitState[], content: Content): number {
  if (units.length === 0) return 0;
  return units.reduce((s, u) => s + unitAbility(u, content), 0) / units.length;
}

/** 전술마다 배치와 그 좌우 뒤집기. 사선 좌·우는 서로의 뒤집기라 뒤집지 않는다. */
export function candidates(state: GameState, content: Content): Candidate[] {
  const list: Candidate[] = [];
  for (const tactic of TACTIC_IDS) {
    const base = tacticFormation(state, tactic, content);
    list.push({ tactic, mirrored: false, formation: base });
    if (MIRROR_TACTIC[tactic] === undefined) {
      list.push({ tactic, mirrored: true, formation: mirrorFormation(base) });
    }
  }
  return list;
}

/**
 * 등급 3 사진에 대해 후보마다 모의 전투를 돌려 승률이 가장 높은 배치를 고른다.
 * 모의 전투의 난수는 게임 난수에서 갈라내기만 하고 게임 상태는 바꾸지 않는다.
 */
export function bestAgainstSnapshot(
  state: GameState,
  snap: ReportL3,
  content: Content,
  sims: number = SIM_PER_CANDIDATE,
): Candidate {
  const exp = battleExpedition(state)!;
  const pool = new Set([...exp.units, ...exp.reserves]);
  const ours = state.player.units.filter((u) => pool.has(u.id));
  const enemy = estimateEnemy(snap, averageAbility(ours, content));
  const base = createRng(state.rngState);
  let best: Candidate | undefined;
  let bestWins = -1;
  for (const cand of candidates(state, content)) {
    const a = withRankBonus(
      armyFrom(
        state.player.units,
        state.player.generals,
        cand.formation,
        pool,
        cand.formation.reserves,
        content,
      ),
      startMoraleBonus(state, currentRank(state, content).moraleBonus, content),
    );
    let wins = 0;
    for (let i = 0; i < sims; i++) {
      const rng = base.fork(`lab:${cand.tactic}:${cand.mirrored ? 1 : 0}:${i}`);
      const r = simulateBattle({ a, b: enemy, recordEvents: false }, content, rng);
      if (r.winner === "a") wins += 1;
    }
    if (wins > bestWins) {
      best = cand;
      bestWins = wins;
    }
  }
  return best!;
}
