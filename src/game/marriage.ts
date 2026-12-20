import { chronicle } from "./chronicle";
import type { Content } from "@content/schema";
import { manorLevel } from "./family";
import { addNews } from "./news";
import type { GameState } from "./types";

/**
 * 혼인(4단계 T42, 기획서 16장). 큰 결정 1회(가문). applyDecision이 결정을 센다.
 * 조건: 상대가 성년, 친밀 minAffinity 이상, 아직 혼인 전, 저택 배우자 정원 안.
 * 원한이 있어도 친밀이 넘으면 혼인할 수 있다. 소식 한 줄(그 계절, 확인된 사실).
 * state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

/** 지금 저택의 배우자 정원(저택 등급은 T45). 등급이 표보다 높으면 표의 마지막 값. */
export function spouseCap(state: GameState, content: Content): number {
  const caps = content.campaign.marriage.spousesByManor;
  return caps[Math.min(manorLevel(state), caps.length) - 1]!;
}

export function spouseCount(state: GameState): number {
  return state.family.filter((m) => m.marriedAt !== undefined).length;
}

/** 혼인 검사. 막히면 거부 코드. */
export function marriageBlock(
  state: GameState,
  memberId: string,
  content: Content,
): string | undefined {
  const m = state.family.find((x) => x.id === memberId);
  if (m === undefined) return "unknownFamilyMember";
  if (m.marriedAt !== undefined) return "alreadyMarried";
  if (m.age < content.campaign.royals.adultAge) return "notAdult";
  if (m.affinity < content.campaign.marriage.minAffinity) return "marriageAffinity";
  if (spouseCount(state) >= spouseCap(state, content)) return "spouseCap";
  return undefined;
}

export function marry(state: GameState, memberId: string, content: Content): string | undefined {
  const block = marriageBlock(state, memberId, content);
  if (block !== undefined) return block;
  const m = state.family.find((x) => x.id === memberId)!;
  const c = state.clock;
  m.marriedAt = { ...c };
  chronicle(state, "married", { people: [{ id: m.id, name: m.profile.name }] });
  addNews(
    state,
    [
      {
        id: `news-${c.year}-${c.season}-marriage-${m.id}`,
        when: { ...c },
        kind: "person",
        textKey: "news.person.marriage",
        params: { kingdom: m.kingdomId, name: m.profile.name },
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
  return undefined;
}
