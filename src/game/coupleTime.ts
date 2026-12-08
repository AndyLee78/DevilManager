import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { birthSkip, rollBirth } from "./birth";
import { birthChance } from "./compat";
import { openExpeditions } from "./expeditionRoster";
import { addNews } from "./news";
import type { GameState } from "./types";

/**
 * 부부의 시간(2026-12-07 개정, 기획서 16장). 큰 결정 1회로 혼인한 배우자 한 명과 시간을 보낸다.
 * 계절 전체를 쓰는 일이 아니라 결정하는 순간 출생 판정을 한 번 한다. 확률은 부부 상성, 품질은 지금의 친밀.
 * - 끝나지 않은 원정이 있으면 쓸 수 없다. 쓴 뒤 같은 계절에 원정을 선포하는 것은 막지 않는다.
 * - 같은 배우자에게는 한 계절에 한 번. 다른 배우자에게는 결정이 남아 있으면 또 쓴다.
 * - 무작위는 게임 시드에서 연도·계절·배우자로 갈라 쓴다(rngState를 쓰지도, 나아가게 하지도 않는다).
 *   그래서 다시 불러오거나 다른 결정의 순서를 바꿔도 같은 배우자, 같은 계절의 결과는 같다.
 * 결정 수는 applyDecision이 센다.
 */

/** 부부의 시간을 쓸 수 없는 이유(거부 코드). 쓸 수 있으면 undefined. */
export function coupleTimeBlock(
  state: GameState,
  memberId: string,
  content: Content,
): string | undefined {
  const m = state.family.find((x) => x.id === memberId);
  if (m === undefined) return "unknownFamilyMember";
  if (m.marriedAt === undefined) return "unmarried";
  if ((state.coupleTime ?? []).some((x) => x.memberId === memberId)) return "coupleTimeTaken";
  if (openExpeditions(state).length > 0) return "lordAway";
  return birthSkip(state, m, content);
}

/** 지금 부부의 시간을 쓸 수 있는 배우자 id(가문 순서). */
export function coupleTimeReady(state: GameState, content: Content): string[] {
  return state.family
    .filter((m) => coupleTimeBlock(state, m.id, content) === undefined)
    .map((m) => m.id);
}

/**
 * 부부의 시간을 쓴다. state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다). 막히면 거부 코드.
 * 결과는 state.coupleTime에 남는다(아이가 생겼으면 childId). 출생 소식은 그 계절 소식이다.
 */
export function takeCoupleTime(
  state: GameState,
  memberId: string,
  content: Content,
): string | undefined {
  const block = coupleTimeBlock(state, memberId, content);
  if (block !== undefined) return block;
  const m = state.family.find((x) => x.id === memberId)!;
  const c = state.clock;
  const rng = createRng(state.seed).fork(`birth:${c.year}.${c.season}:${memberId}`);
  const born = rollBirth(state, m, birthChance(state, m, content), content, rng);
  state.coupleTime = [
    ...(state.coupleTime ?? []),
    born === undefined ? { memberId } : { memberId, childId: born.child.id },
  ];
  if (born !== undefined) addNews(state, [born.news], state.clock);
  return undefined;
}
