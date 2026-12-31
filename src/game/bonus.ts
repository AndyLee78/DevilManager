import type { Content } from "@content/schema";
import { fail, ok, type Result } from "./result";
import type { BonusKind, Clock, GameState, LedgerEntry } from "./types";

/**
 * 덤(T153, 기획서 20.2절, Q-088). 규칙은 「덤을 받았다」만 알고, 무엇을 보고 받는지는 모른다.
 * - spoils: 이번 계절에 받은 던전 보상이나 배상에 얹는다. 보상 하나에 한 번이다.
 * - relief: 공물이 모자랄 때(0 미만) 받는다.
 * 저장에는 올해 받은 때만 남긴다. 받지 않는 판은 덤이 없을 때와 똑같이 흐른다. 난수를 쓰지 않는다.
 */

const REWARDS: readonly LedgerEntry["kind"][] = ["reward.dungeon", "reward.kingdom"];

/** 지금 받을 수 있는 덤. 받을 것이 없거나 올해 몫을 다 썼으면 없다. */
export interface BonusOffer {
  kind: BonusKind;
  amount: number;
  /** 이번 것까지 넣어 올해 더 받을 수 있는 수. */
  left: number;
}

function sameWeek(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season && a.week === b.week;
}

/** 덤을 얹을 보상: 이번 계절에 마지막으로 받은 것. 볼모와 바꾸어 돌려준 배상에는 얹지 않는다. */
function lastReward(state: GameState): LedgerEntry | undefined {
  const { year, season } = state.clock;
  const last = state.log.filter((l) => REWARDS.includes(l.kind)).at(-1);
  if (last === undefined || last.amount <= 0) return undefined;
  return last.when.year === year && last.when.season === season ? last : undefined;
}

export function bonusOffer(
  state: GameState,
  kind: BonusKind,
  content: Content,
): BonusOffer | undefined {
  const b = content.campaign.bonus;
  // 첫해에는 없다. 게임을 배우는 동안 끼어들지 않는다.
  if (state.clock.year < b.fromYear || state.prologue !== undefined) return undefined;
  const taken = (state.bonuses ?? []).filter(
    (x) => x.kind === kind && x.at.year === state.clock.year,
  );
  const left = b[kind].perYear - taken.length;
  if (left <= 0) return undefined;
  if (kind === "relief") {
    return state.tribute < 0 ? { kind, amount: b.relief.amount, left } : undefined;
  }
  const reward = lastReward(state);
  if (reward === undefined || taken.some((x) => sameWeek(x.at, reward.when))) return undefined;
  return { kind, amount: reward.amount * b.spoils.rate, left };
}

/** 덤을 받는다. */
export function takeBonus(state: GameState, kind: BonusKind, content: Content): Result<GameState> {
  const offer = bonusOffer(state, kind, content);
  if (offer === undefined) return fail("noBonus");
  // spoils는 보상을 받은 때를 적는다. 같은 보상에 두 번 얹지 않으려는 것이다.
  const at = { ...(kind === "spoils" ? lastReward(state)!.when : state.clock) };
  const next = structuredClone(state);
  next.bonuses = [
    ...(next.bonuses ?? []).filter((x) => x.at.year === state.clock.year),
    { kind, at },
  ];
  next.tribute += offer.amount;
  next.log.push({ when: { ...state.clock }, kind: `bonus.${kind}`, amount: offer.amount });
  return ok(next);
}
