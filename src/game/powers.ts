import type { Content } from "@content/schema";
import type { ArmyInput, BattleResult, CellId, PowerId, Side } from "@engine/battle/types";
import { consumePerk, perkReady } from "./council";
import { powerUnlocks, rankAtLeast } from "./levels";
import { fail, ok, type Result } from "./result";
import { addThreat } from "./threat";
import type { Clock, GameState } from "./types";
import { shiftedCohesion } from "./traditions";

/**
 * 군주의 권능(T121, 기획서 5.2절). 효과는 엔진(engine/battle/powers.ts)이 낸다. 여기서는 무엇을 몇 번
 * 쓸 수 있는지와 전투 뒤의 값을 정한다. 자동 진행과 참모는 권능을 쓰지 않는다.
 */

/** 지금 등급에서 열린 권능. 열리는 순서다. */
export function unlockedPowers(state: GameState, content: Content): PowerId[] {
  return powerUnlocks(state.lord.lineage, content)
    .filter((p) => rankAtLeast(state.lord.rank, p.rank, content))
    .map((p) => p.id);
}

/** 장전할 수 있는 권능의 수. 특전 「권능 한 번 더」가 있으면 한 칸 는다(Q-070). */
export function powerSlots(state: GameState, content: Content): number {
  const extra = perkReady(state, "extraPower") ? 1 : 0;
  return Math.min(content.campaign.powers.slots + extra, unlockedPowers(state, content).length);
}

/** 특전을 빼고 한 전투에 쓸 수 있는 횟수. */
function baseUses(state: GameState, content: Content): number {
  const { uses } = content.campaign.powers;
  return rankAtLeast(state.lord.rank, uses.moreFrom, content) ? uses.more : uses.base;
}

/** 한 전투에 쓸 수 있는 횟수. 장전한 수를 넘지 않는다. */
export function powerUses(state: GameState, content: Content): number {
  const extra = perkReady(state, "extraPower") ? 1 : 0;
  return Math.min(baseUses(state, content) + extra, powerSlots(state, content));
}

/** 장전한 권능. 고른 것이 먼저고, 빈 칸은 먼저 열린 권능으로 채운다. */
export function loadedPowers(state: GameState, content: Content): PowerId[] {
  const open = unlockedPowers(state, content);
  const chosen = (state.lord.powers ?? []).filter((id) => open.includes(id));
  return [...new Set([...chosen, ...open])].slice(0, powerSlots(state, content));
}

/** 장전을 고른다. 칸을 모두 채워야 하고, 다음 전투에도 그대로 남는다. */
export function setPowers(
  state: GameState,
  powers: readonly PowerId[],
  content: Content,
): Result<GameState> {
  const open = unlockedPowers(state, content);
  if (powers.some((id) => !open.includes(id))) return fail("powerLocked");
  if (new Set(powers).size !== powers.length || powers.length !== powerSlots(state, content)) {
    return fail("badPowers");
  }
  const next = structuredClone(state);
  next.lord.powers = [...powers];
  return ok(next);
}

/** 봉인이 풀리는 때. 봉인되지 않았으면 undefined. */
export function powersSealedUntil(state: GameState): Clock | undefined {
  const until = state.lord.powersSealedUntil;
  return until !== undefined && seasonIndex(state.clock) < seasonIndex(until) ? until : undefined;
}

/** 용사에게 졌다: 지금부터 sealSeasons 계절 동안 쓰지 못한다. 봉인 중이면 새로 센다. state를 직접 바꾼다. */
export function sealPowers(state: GameState, content: Content): void {
  const at = seasonIndex(state.clock) + content.campaign.powers.sealSeasons;
  state.lord.powersSealedUntil = {
    year: Math.floor(at / 4),
    season: (at % 4) as Clock["season"],
    week: 0,
  };
}

/** 플레이어의 전투를 여는 함수들이 함께 받는 것. */
export interface BattleOpts {
  recordEvents?: boolean;
  /** 「기만」으로 무승부로 만들 겹친 칸(T126). 배치 화면에서 고른다. */
  deceive?: CellId;
}

/** 지금 「기만」을 쓸 수 있는가: 장전했고 봉인되지 않았다. 적의 칸을 아는지는 deceivableCells가 본다. */
export function deceptionReady(state: GameState, content: Content): boolean {
  return (
    loadedPowers(state, content).includes("deception") && powersSealedUntil(state) === undefined
  );
}

/** 플레이어 군대에 장전한 권능을 싣는다. 열린 것이 없거나 봉인 중이면 그대로다. */
export function withPowers(
  army: ArmyInput,
  state: GameState,
  content: Content,
  { deceive }: BattleOpts = {},
): ArmyInput {
  const loaded = loadedPowers(state, content);
  if (loaded.length === 0 || powersSealedUntil(state) !== undefined) return army;
  return {
    ...army,
    powers: {
      loaded,
      uses: powerUses(state, content),
      ...(deceive !== undefined && loaded.includes("deception") ? { deceive } : {}),
    },
  };
}

/**
 * 전투 뒤의 값. 다른 뒤처리(연대, 위협도) 다음에 부른다. state를 직접 바꾼다.
 * - 핏빛 계약을 받은 부대의 연대가 준다. 승패로 바뀌는 연대와 따로 매긴다.
 * - 이겼으면 소문이 나 위협도가 오른다. 던전에서는 오르지 않는다(Q-069).
 * - 특전이 없었으면 못 쓸 횟수까지 썼으면 특전이 사라진다.
 */
export function settlePowers(
  state: GameState,
  result: BattleResult,
  at: { side: Side; dungeon?: boolean },
  content: Content,
): void {
  const used = (result.powersUsed ?? []).filter((p) => p.side === at.side);
  if (used.length === 0) return;
  const k = content.campaign.powers;
  for (const p of used) {
    if (p.power !== "bloodPact") continue;
    const unit = state.player.units.find((u) => u.id === p.unitId);
    if (unit !== undefined) unit.cohesion = shiftedCohesion(unit, k.bloodPactCoh, content);
  }
  if (result.winner === at.side && at.dungeon !== true) addThreat(state, k.threat, content);
  if (used.length > baseUses(state, content)) consumePerk(state, "extraPower");
}

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}
