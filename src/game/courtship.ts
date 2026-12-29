import type { Content } from "@content/schema";
import type { Rng } from "@engine/rng";
import { openExpeditions } from "./expeditionRoster";
import { currentLevel } from "./intel";
import { adultPrince, princeGeneral, rollStartLoyalty } from "./princes";
import { isRuined } from "./territory";
import type { Clock, Courtship, GameState, NewsItem, Royal } from "./types";

/**
 * 구애(4단계 T39, 기획서 15.3절).
 * - 착수: 큰 결정 1회. 대상 왕국 정보 등급 2 이상, 그 왕국과 원정 중이 아님, 동시에 1건.
 * - 계절 끝: 예물을 내면 진척 +1. 못 내면 missed + 1, missLimit 연속이면 끝난다.
 *   진척이 필요 계절에 닿으면 공주가 가문에 들고 왕족 명부에서 빠진다.
 * - 그 왕국에 원정을 선포하거나 멸망시키면 끝난다.
 * 성년 왕자에게 하면 충성 교섭이다(T143, Q-097 A). 자리, 기간, 예물이 같고, 끝나면 충성을 안고 장군 명부에 든다.
 * 상태를 바꾸는 함수는 state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

export interface CourtshipTerms {
  need: number;
  gift: number;
  vassal: boolean;
}

/** 지금 그 왕국에 구애하면 필요한 계절과 계절 예물. 속국은 독립국의 40%(올림), 예물 50%. */
export function courtshipTerms(
  state: Pick<GameState, "territories">,
  kingdomId: string,
  content: Content,
): CourtshipTerms {
  const c = content.campaign.courtship;
  const def = content.kingdoms.find((k) => k.id === kingdomId);
  if (def === undefined) throw new Error(`unknown kingdom ${kingdomId}`);
  const vassal = state.territories[kingdomId]?.status === "vassal";
  const need = c.seasons[def.size];
  const gift = c.gift[def.size];
  return vassal
    ? { need: Math.ceil(need * c.vassalSeasonsMult), gift: gift * c.vassalGiftMult, vassal }
    : { need, gift, vassal };
}

function princessOf(state: GameState, kingdomId: string, royalId: string): Royal | undefined {
  return state.kingdoms[kingdomId]?.royals.find(
    (r) => r.id === royalId && r.sex === "f" && r.profile !== undefined,
  );
}

/** 구애나 충성 교섭의 상대가 될 수 있는 사람의 이름. 없으면 undefined. */
function targetName(state: GameState, kingdomId: string, royalId: string): string | undefined {
  return (
    princessOf(state, kingdomId, royalId)?.profile?.name ??
    adultPrince(state, kingdomId, royalId)?.prince.name
  );
}

function atWarWith(state: GameState, kingdomId: string): boolean {
  return openExpeditions(state).some(
    (exp) => exp.targetKind === "kingdom" && exp.targetId === kingdomId,
  );
}

/** 착수 검사. 막히면 거부 코드. */
export function courtshipBlock(
  state: GameState,
  kingdomId: string,
  royalId: string,
  content: Content,
): string | undefined {
  if (state.kingdoms[kingdomId] === undefined) return "unknownKingdom";
  if (state.courtship !== null) return "courtshipBusy";
  if (isRuined(state, kingdomId)) return "ownTerritory";
  if (currentLevel(state, kingdomId) < content.campaign.courtship.minIntel) {
    return "courtshipIntel";
  }
  if (atWarWith(state, kingdomId)) return "courtshipAtWar";
  if (targetName(state, kingdomId, royalId) === undefined) return "notAdultRoyal";
  return undefined;
}

/** 착수. 큰 결정은 applyDecision이 센다. */
export function startCourtship(
  state: GameState,
  kingdomId: string,
  royalId: string,
  content: Content,
): string | undefined {
  const block = courtshipBlock(state, kingdomId, royalId, content);
  if (block !== undefined) return block;
  state.courtship = {
    kingdomId,
    royalId,
    progress: 0,
    ...courtshipTerms(state, kingdomId, content),
    missed: 0,
    ...(adultPrince(state, kingdomId, royalId) === undefined ? {} : { target: "prince" as const }),
    startedAt: { ...state.clock },
  };
  return undefined;
}

function news(
  outcome: "Joined" | "Failed" | "Ended",
  c: Courtship,
  name: string | undefined,
  when: Clock,
): NewsItem {
  const key = `${c.target === "prince" ? "prince" : "courtship"}${outcome}`;
  return {
    id: `news-${when.year}-${when.season}-${key}-${c.royalId}`,
    when: { ...when },
    kind: "person",
    textKey: `news.person.${key}`,
    params: { kingdom: c.kingdomId, ...(name === undefined ? {} : { name }) },
    confirmed: true,
    wrong: false,
  };
}

/**
 * 원정 선포나 멸망으로 그 왕국과의 구애를 끝낸다. 끝났으면 소식(지금 계절)을 돌려준다.
 */
export function interruptCourtship(state: GameState, kingdomId: string): NewsItem[] {
  const c = state.courtship;
  if (c === null || c.kingdomId !== kingdomId) return [];
  state.courtship = null;
  const name = targetName(state, c.kingdomId, c.royalId);
  return [news("Ended", c, name, state.clock)];
}

/** 이번 계절 끝에 실제로 낼 예물. tribute는 앞의 비용을 모두 낸 공물이다. 예상 수지가 읽는다(T150). */
export function dueCourtshipGift(state: GameState, tribute: number): number {
  const c = state.courtship;
  if (c === null || isRuined(state, c.kingdomId)) return 0;
  if (targetName(state, c.kingdomId, c.royalId) === undefined) return 0;
  return tribute < c.gift ? 0 : c.gift;
}

/**
 * 계절 끝(공물 정산 뒤). 소식은 다음 계절(arrives)에 들어온다.
 * rng는 가문에 들 때 시작 친밀을 뽑는 데만 쓴다.
 */
export function settleCourtship(
  state: GameState,
  content: Content,
  rng: Rng,
  arrives: Clock,
): NewsItem[] {
  const c = state.courtship;
  if (c === null) return [];
  const cfg = content.campaign.courtship;
  const kingdom = state.kingdoms[c.kingdomId];
  const royal = princessOf(state, c.kingdomId, c.royalId);
  const prince = adultPrince(state, c.kingdomId, c.royalId);
  const name = targetName(state, c.kingdomId, c.royalId);
  // 상대가 명부에 없으면(떠남, 멸망) 끝난다.
  if (kingdom === undefined || name === undefined || isRuined(state, c.kingdomId)) {
    state.courtship = null;
    return [news("Ended", c, name, arrives)];
  }
  if (state.tribute < c.gift) {
    c.missed += 1;
    if (c.missed >= cfg.missLimit) {
      state.courtship = null;
      return [news("Failed", c, name, arrives)];
    }
    return [];
  }
  state.tribute -= c.gift;
  state.log.push({ when: { ...state.clock }, kind: "courtship.gift", amount: -c.gift });
  c.missed = 0;
  c.progress += 1;
  if (c.progress < c.need) return [];
  if (prince !== undefined) {
    const loyalty = rollStartLoyalty(state, c.kingdomId, c.vassal, content, rng);
    state.player.generals.push(princeGeneral(prince, c.kingdomId, loyalty, content));
  } else if (royal !== undefined) {
    const [lo, hi] = c.vassal ? cfg.vassalAffinity : cfg.affinity;
    state.family.push({
      id: royal.id,
      kingdomId: c.kingdomId,
      age: royal.age,
      profile: royal.profile!,
      affinity: rng.int(lo, hi),
      joinedBy: "courtship",
      joinedAt: { ...arrives },
    });
  }
  kingdom.royals = kingdom.royals.filter((r) => r.id !== c.royalId);
  state.courtship = null;
  return [news("Joined", c, name, arrives)];
}
