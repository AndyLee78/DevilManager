import type { Content } from "@content/schema";
import type { ArmyInput, UnitInput } from "@engine/battle/types";
import { chronicle } from "./chronicle";
import { KEEP_ID } from "./prologue";
import { awayOnExpedition } from "./expeditionRoster";
import { fail, ok, type Result } from "./result";
import type { GameState } from "./types";

/**
 * 용사의 유물(T131, 기획서 21.2절, Q-083). 격퇴한 파티마다 하나이고, 유물의 id는 파티의 id다.
 *
 * 가진 유물은 player.relics에, 붙인 곳은 부대의 relic에 적는다. 붙은 부대가 없으면 창고에 있는 것이다. 그래서
 * 부대가 떠나면 따로 하는 일 없이 창고로 돌아온다. 용사가 유물을 기억하거나 되찾으러 오는 칸은 두지 않는다.
 */

/** 유물 하나의 효과. 시작 사기나 주는 피해 가운데 하나다. */
export type RelicEffect = Content["campaign"]["heroRaid"]["parties"][number]["relic"];

export function relicEffect(id: string, content: Content): RelicEffect | undefined {
  return content.campaign.heroRaid.parties.find((p) => p.id === id)?.relic;
}

/** 격퇴한 파티의 유물을 얻는다. 이미 있으면 그대로다. state를 직접 바꾼다. */
export function takeRelic(state: GameState, party: string): void {
  if (state.player.relics?.includes(party) === true) return;
  (state.player.relics ??= []).push(party);
  chronicle(state, "relic", { place: KEEP_ID, relic: party });
}

/**
 * 유물을 부대에 붙인다. unitId가 null이면 창고에 둔다. 다른 부대에 있던 것은 옮겨 오고, 그 부대에 있던 다른
 * 유물은 창고로 간다. 큰 결정을 쓰지 않는다. 원정에 나간 부대가 끼면 거부한다.
 */
export function assignRelic(
  state: GameState,
  relic: string,
  unitId: string | null,
): Result<GameState> {
  if (state.player.relics?.includes(relic) !== true) return fail("noRelic");
  const { units } = state.player;
  const holder = units.find((u) => u.relic === relic);
  const target = units.find((u) => u.id === unitId);
  if (unitId !== null && target === undefined) return fail("unknownUnit");
  if (target?.mercenary !== undefined) return fail("mercenary");
  if (holder === target) return ok(state);
  if ([holder, target].some((u) => u !== undefined && awayOnExpedition(state, u.id))) {
    return fail("unitAway");
  }
  const next = structuredClone(state);
  for (const u of next.player.units) {
    if (u.id === holder?.id) delete u.relic;
    if (u.id === target?.id) u.relic = relic;
  }
  return ok(next);
}

/**
 * 플레이어 군대(출전과 예비대)에 유물의 효과를 싣는다. 적을 가리지 않는다. 등급 오라와 전통 다음에 부른다.
 * 사기는 더하고, 피해는 전통의 비율과 더한다(곱하지 않는다).
 */
export function withRelics(army: ArmyInput, state: GameState, content: Content): ArmyInput {
  const held = new Map(
    state.player.units.flatMap((u) => (u.relic === undefined ? [] : [[u.id, u.relic] as const])),
  );
  if (held.size === 0) return army;
  const apply = (input: UnitInput): UnitInput => {
    const id = held.get(input.id);
    const effect = id === undefined ? undefined : relicEffect(id, content);
    if (effect === undefined) return input;
    return "morale" in effect
      ? { ...input, rankBonus: (input.rankBonus ?? 0) + effect.morale }
      : { ...input, damageMult: (input.damageMult ?? 1) + effect.damage };
  };
  return {
    ...army,
    units: army.units.map(apply),
    ...(army.reserves === undefined ? {} : { reserves: army.reserves.map(apply) }),
  };
}
