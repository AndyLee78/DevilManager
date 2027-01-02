import type { Content } from "@content/schema";
import type { CellId, TroopId } from "@engine/battle/types";
import { classifyTactic } from "./expedition";
import { awayOnExpedition } from "./expeditionRoster";
import { barracksCapacity, foundCost } from "./facilities";
import { seasonSettleTotal } from "./forecast";
import { generalSlots } from "./levels";
import { marketOpen } from "./market";
import { successions, successors, type Succession, type Successor } from "./succession";
import type { GameState } from "./types";
import { garrisonedUnits, refillFormation } from "./vassal";

/**
 * 참모의 추천(T67, 개선 기획서 I-07): 후임과 보충. 읽기만 한다.
 * 배속, 창설, 공물을 쓰는 일은 플레이어가 병영에서 한다(Q-040). 손볼 것이 없으면 비어 있다.
 */

/** 출전 수. 구조 상수다. */
const SORTIE = 11;

export interface SuccessorAdvice extends Succession {
  successor: Successor;
}

export interface ReinforceAdvice {
  /** 출전 11칸에서 모자라는 부대 수. 주둔 부대는 세지 않는다. */
  short: number;
  /** 지금 편성의 전술에서 비는 칸의 병종. */
  troop: TroopId;
  /** 부대 하나의 창설 비용. */
  cost: number;
  /** 지금 창설할 수 없는 까닭. */
  block?: "barracksFull" | "notEnoughTribute";
}

/** 빚(Q-052): 계절 끝 정산 뒤 공물이 0 아래로 예상된다. 그러면 연대가 떨어지고 용병이 떠난다. */
export interface DebtAdvice {
  /** 정산 뒤의 예상 잔액(음수). */
  endBalance: number;
  /** 시장이 열려 부대를 팔아 갚을 수 있다. */
  canSell: boolean;
}

export interface StaffAdvice {
  debt?: DebtAdvice;
  successors: SuccessorAdvice[];
  reinforce?: ReinforceAdvice;
}

/** 부대마다 열이 맞는(T186) 다른 장군을 권한다. 같은 장군을 두 부대에 권하지 않는다. */
function adviseSuccessors(state: GameState, content: Content): SuccessorAdvice[] {
  const led = state.player.units.filter((u) => u.generalId !== undefined).length;
  let slots = generalSlots(state, content) - led;
  const taken = new Set<string>();
  return successions(state, content).flatMap((s) => {
    // 빈 자리를 채우려면 장군 슬롯이 남아야 한다. 지휘관을 바꾸는 것은 수가 같다.
    if (s.vacant !== undefined && slots <= 0) return [];
    if (awayOnExpedition(state, s.unit.id)) return [];
    const successor = successors(state, s.unit, content).find(
      (x) => x.fits && !taken.has(x.general.id),
    );
    if (successor === undefined) return [];
    taken.add(successor.general.id);
    if (s.vacant !== undefined) slots -= 1;
    return [{ ...s, successor }];
  });
}

function adviseReinforce(state: GameState, content: Content): ReinforceAdvice | undefined {
  const garrisoned = garrisonedUnits(state);
  const short = SORTIE - state.player.units.filter((u) => !garrisoned.has(u.id)).length;
  if (short <= 0) return undefined;
  // 계절 끝에 저절로 채워질 칸을 먼저 채워 본 뒤 비는 칸을 본다.
  const filled = structuredClone(state);
  refillFormation(filled, content);
  const f = filled.player.formation;
  const gap = content.tactics[classifyTactic(f, content)].find(
    (slot) => f.cells[slot.cell as CellId] === undefined,
  );
  if (gap === undefined) return undefined;
  const cost = foundCost(state, content);
  const block =
    state.player.units.length >= barracksCapacity(state, content)
      ? "barracksFull"
      : state.tribute < cost
        ? "notEnoughTribute"
        : undefined;
  return { short, troop: gap.troop, cost, ...(block === undefined ? {} : { block }) };
}

function adviseDebt(state: GameState, content: Content): DebtAdvice | undefined {
  const endBalance = state.tribute + seasonSettleTotal(state, content);
  return endBalance < 0 ? { endBalance, canSell: marketOpen(state, content) } : undefined;
}

export function staffAdvice(state: GameState, content: Content): StaffAdvice {
  const debt = adviseDebt(state, content);
  const reinforce = adviseReinforce(state, content);
  return {
    ...(debt === undefined ? {} : { debt }),
    successors: adviseSuccessors(state, content),
    ...(reinforce === undefined ? {} : { reinforce }),
  };
}
