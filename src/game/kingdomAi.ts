import type { Content } from "@content/schema";
import type { CellId, Row } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import { assignFormation, pickTactic, TACTIC_IDS, zeroTactics } from "./formation";
import { cultureWeights } from "./kingdomGen";
import type { Clock, FormationState, GameState, KingdomState, TacticId } from "./types";

/**
 * 왕국 AI(2단계 T16). 기획서 10.2절의 「계절마다 하는 일」 중 성장, 충원, 편성과 「편성 규칙」.
 * 장군 은퇴·보충, 국경 전투, 시장은 이후 단계에서 한다.
 */

/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;
const LANES = 7;
/** 대응에 쓰는 최근 전투 수(작업 지시서 T16). */
const RECENT_BATTLES = 3;

export interface BattleRecord {
  kingdomId: string;
  tactic: TacticId;
  won: boolean;
  when: Clock;
}

export interface KingdomCtx {
  clock: Clock;
  /** 그 왕국 근처(그 왕국과 길로 이어진 노드)에서 플레이어가 치른 최근 전투, 오래된 것부터. */
  history: BattleRecord[];
  /**
   * 이번 계절에 충원할 패주 부대 id → 충원 비율(0~1). 원정이 남긴 KingdomState.routed에서
   * kingdomContext가 채운다(보급로가 끊겼으면 앞의 절반, 올림). 5단계 T55, Q-012.
   */
  routed: Record<string, number>;
}

/**
 * X를 이기는 전술. 기본 셋은 방벽 > 쐐기 > 날개 > 방벽.
 * 사선은 반대쪽에 몰아 서는 사선으로 맞선다(Q-037 진단 4: 상대 몰림의 반대쪽 레인이 비어 놀게 된다).
 */
export const BEATS: Record<TacticId, TacticId> = {
  wedge: "bulwark",
  wings: "wedge",
  bulwark: "wings",
  obliqueLeft: "obliqueRight",
  obliqueRight: "obliqueLeft",
};

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

/** 그 왕국 자신과 길로 이어진 노드들. */
export function nearbyNodes(kingdomId: string, content: Content): Set<string> {
  const near = new Set([kingdomId]);
  for (const e of content.map.edges) {
    if (e.a === kingdomId) near.add(e.b);
    if (e.b === kingdomId) near.add(e.a);
  }
  return near;
}

export function kingdomContext(state: GameState, kingdomId: string, content: Content): KingdomCtx {
  const near = nearbyNodes(kingdomId, content);
  const k = state.kingdoms[kingdomId];
  const pending = k?.routed ?? [];
  const n =
    k !== undefined && supplyCut(k, state.clock) ? Math.ceil(pending.length / 2) : pending.length;
  const pull = content.campaign.kingdomAi.recruitPull;
  return {
    clock: { ...state.clock },
    history: state.battleHistory.filter((b) => near.has(b.kingdomId)).slice(-RECENT_BATTLES),
    routed: Object.fromEntries(pending.slice(0, n).map((id) => [id, pull])),
  };
}

/** 최근 전투에서 플레이어가 가장 많이 쓴 전술. 동률이면 그중 가장 최근 것. */
export function playerHabit(history: readonly BattleRecord[]): TacticId | undefined {
  const recent = history.slice(-RECENT_BATTLES);
  if (recent.length === 0) {
    return undefined;
  }
  const count = zeroTactics();
  for (const b of recent) count[b.tactic] += 1;
  const best = Math.max(...TACTIC_IDS.map((t) => count[t]));
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const t = recent[i]!.tactic;
    if (count[t] === best) {
      return t;
    }
  }
  return undefined;
}

export function tacticWeights(
  kingdom: KingdomState,
  ctx: KingdomCtx,
  content: Content,
): Record<TacticId, number> {
  const def = content.kingdoms.find((k) => k.id === kingdom.id);
  if (def === undefined) {
    throw new Error(`unknown kingdom ${kingdom.id}`);
  }
  const weights = cultureWeights(def.cultures, content);
  const habit = playerHabit(ctx.history);
  if (habit !== undefined) {
    // 위협도(5단계)가 없으므로 counterWeightThreat는 아직 쓰지 않는다.
    weights[BEATS[habit]] += content.campaign.kingdomAi.counterWeight;
  }
  return weights;
}

function cellRow(cell: CellId): Row {
  return cell[0] as Row;
}

/** 출전 부대 하나를 같은 열의 빈 칸으로 옮긴다. 옮길 곳이 없으면 그대로 둔다. */
function shiftOne(formation: FormationState, rng: Rng): FormationState {
  const cells = { ...formation.cells };
  const taken = new Set(Object.keys(cells) as CellId[]);
  const movable = (Object.keys(cells) as CellId[]).filter((cell) => {
    const row = cellRow(cell);
    for (let lane = 1; lane <= LANES; lane += 1) {
      if (!taken.has(`${row}${lane}` as CellId)) return true;
    }
    return false;
  });
  if (movable.length === 0) {
    return { cells, reserves: [...formation.reserves] };
  }
  const from = movable[rng.int(0, movable.length - 1)]!;
  const row = cellRow(from);
  const empty: CellId[] = [];
  for (let lane = 1; lane <= LANES; lane += 1) {
    const c = `${row}${lane}` as CellId;
    if (!taken.has(c)) empty.push(c);
  }
  const to = empty[rng.int(0, empty.length - 1)]!;
  cells[to] = cells[from];
  delete cells[from];
  return { cells, reserves: [...formation.reserves] };
}

/** 전술을 뽑고, 부대를 배정하고, 1~2개 부대를 같은 열 빈 칸으로 옮긴 변형을 만든다. */
export function chooseFormation(
  kingdom: KingdomState,
  ctx: KingdomCtx,
  content: Content,
  rng: Rng,
): { tactic: TacticId; formation: FormationState } {
  const tactic = pickTactic(tacticWeights(kingdom, ctx, content), rng);
  let formation = assignFormation(kingdom.units, tactic, content);
  const [lo, hi] = content.campaign.kingdomAi.variantMoves;
  const moves = rng.int(lo, hi);
  for (let i = 0; i < moves; i += 1) {
    formation = shiftOne(formation, rng);
  }
  return { tactic, formation };
}

function reform(kingdom: KingdomState, ctx: KingdomCtx, content: Content, rng: Rng): KingdomState {
  const { tactic, formation } = chooseFormation(kingdom, ctx, content, rng);
  return { ...kingdom, formation, lastTactic: tactic };
}

function supplyCut(kingdom: KingdomState, clock: Clock): boolean {
  return (
    kingdom.supplyCutUntil !== undefined &&
    seasonIndex(clock) <= seasonIndex(kingdom.supplyCutUntil)
  );
}

/**
 * 계절 처리: 1. 성장 2. 충원 4. 편성. (3. 장군의 노화는 ageAllGenerals, 망명 장군은 market.ts의 yearlyKingdomExiles)
 * 입력을 바꾸지 않고 새 왕국 상태를 돌려준다.
 */
export function seasonTick(
  kingdom: KingdomState,
  ctx: KingdomCtx,
  content: Content,
  rng: Rng,
): KingdomState {
  const k: KingdomState = structuredClone(kingdom);
  const ai = content.campaign.kingdomAi;
  const capOver = content.campaign.growth.capOverFound;
  const def = content.kingdoms.find((d) => d.id === k.id)!;

  // 1. 성장: 훈련 시설 수만큼, 연대가 낮은 부대부터. 보급로가 끊겼으면 반감.
  const half = supplyCut(k, ctx.clock) ? 0.5 : 1;
  const growers = [...k.units]
    .sort((a, b) => a.cohesion - b.cohesion)
    .slice(0, ai.facilities[def.size]);
  for (const unit of growers) {
    unit.cohesion = Math.min(COHESION_MAX, unit.cohesion + ai.growthCoh * half);
    const cap = unit.foundStat + capOver;
    const mains = content.troops.find((t) => t.id === unit.troop)!.mainStats;
    for (const s of mains) {
      unit.stats[s] = Math.min(cap, Math.max(unit.stats[s], unit.stats[s] + ai.growthStat * half));
    }
  }

  // 2. 충원: 패주한 부대는 충원 비율만큼 신병 연대 쪽으로 끌린다(기획서 7.2절).
  // 충원한 부대는 대기 목록에서 지운다. 남은 부대(보급로가 끊긴 계절의 뒤 절반)는 다음 계절에 한다.
  for (const unit of k.units) {
    const ratio = ctx.routed[unit.id];
    if (ratio !== undefined && ratio > 0) {
      const r = Math.min(1, ratio);
      unit.cohesion += (ai.recruitCohesion - unit.cohesion) * r;
    }
  }
  if (k.routed !== undefined) {
    const alive = new Set(k.units.map((u) => u.id));
    const left = k.routed.filter((id) => !(id in ctx.routed) && alive.has(id));
    if (left.length > 0) k.routed = left;
    else delete k.routed;
  }

  // 4. 편성.
  return reform(k, ctx, content, rng);
}

/** 정찰에 발각되면 편성을 다시 짠다(기획서 11.1절). */
export function onDetected(
  kingdom: KingdomState,
  ctx: KingdomCtx,
  content: Content,
  rng: Rng,
): KingdomState {
  return reform(kingdom, ctx, content, rng);
}

/** 원정을 선포받으면 reformOnDeclare 확률로 편성을 다시 짠다. */
export function onDeclared(
  kingdom: KingdomState,
  ctx: KingdomCtx,
  content: Content,
  rng: Rng,
): KingdomState {
  return rng.chance(content.campaign.kingdomAi.reformOnDeclare)
    ? reform(kingdom, ctx, content, rng)
    : kingdom;
}

/** 원정 중 매주 weeklyShift 확률로 칸 하나를 옮긴다(기획서 11.3절). */
export function weeklyShift(kingdom: KingdomState, content: Content, rng: Rng): KingdomState {
  if (!rng.chance(content.campaign.kingdomAi.weeklyShift)) {
    return kingdom;
  }
  return { ...kingdom, formation: shiftOne(kingdom.formation, rng) };
}
