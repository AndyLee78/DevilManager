import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { interruptCourtship } from "./courtship";
import { rankAtLeast } from "./levels";
import { addNews } from "./news";
import { fail, ok, type Result } from "./result";
import { addThreat } from "./threat";
import type { Expedition, GameState, NewsItem } from "./types";

export { hasHostageFrom, hostageIntelFloor, hostageRebelMult } from "./hostageEffects";

/**
 * 볼모(4단계 T40, 기획서 15.1·15.3절). 큰 결정이 아니라 두 순간에 고르는 선택지다.
 * - field: 흉마귀 이상의 야전 승리 뒤, 받은 배상 대신. 원정이 끝나 지워지기 전(그 계절)까지.
 * - vassal: 속국으로 정한 직후, 또는 속국인 동안 언제든(계절 방침).
 * 결과: 시작 친밀 5~20, 원한, 위협도 +5, 출신 속국 불만 +15(한 번).
 * 볼모가 가문에 있는 동안 그 속국의 반란 확률은 절반이고, 독립국 출신 볼모는 그 왕국 정보 등급을 2 아래로 떨어지지 않게 한다.
 * 4단계에서 볼모가 되는 것은 성년 공주뿐이다(성년 왕자는 7단계).
 */

export type HostageMode = "field" | "vassal";

/** 지금 그 왕국에 볼모를 요구할 수 있는 순간. 없으면 undefined. */
export function hostageMode(
  state: GameState,
  kingdomId: string,
  content: Content,
): HostageMode | undefined {
  if (state.territories[kingdomId]?.status === "vassal") return "vassal";
  if (
    reparationExpedition(state, kingdomId) !== undefined &&
    rankAtLeast(state.lord.rank, content.campaign.hostage.fieldRank, content)
  ) {
    return "field";
  }
  return undefined;
}

/** 그 왕국과의 야전에서 이겨 배상을 받은 원정(끝난 것 포함). 원정이 둘이어도 같은 왕국은 하나다. */
function reparationExpedition(state: GameState, kingdomId: string): Expedition | undefined {
  return state.expeditions.find(
    (e) => e.targetKind === "kingdom" && e.targetId === kingdomId && e.reparation !== undefined,
  );
}

/** 볼모를 요구한다. 대상은 그 왕국의 성년 공주. */
export function takeHostage(
  state: GameState,
  kingdomId: string,
  royalId: string,
  content: Content,
): Result<GameState> {
  const mode = hostageMode(state, kingdomId, content);
  if (mode === undefined) return fail("hostageNotAllowed");
  const royal = state.kingdoms[kingdomId]?.royals.find(
    (r) => r.id === royalId && r.sex === "f" && r.profile !== undefined,
  );
  if (royal === undefined) return fail("notAdultPrincess");
  const h = content.campaign.hostage;
  const next = structuredClone(state);
  const c = next.clock;
  if (mode === "field") {
    // 배상 대신: 받은 배상을 되돌린다.
    const exp = reparationExpedition(next, kingdomId)!;
    const paid = exp.reparation!;
    next.tribute -= paid;
    next.log.push({ when: { ...c }, kind: "reward.kingdom", amount: -paid });
    delete exp.reparation;
  } else {
    const t = next.territories[kingdomId]!;
    t.unrest = Math.max(0, Math.min(100, (t.unrest ?? 0) + h.unrest));
  }
  addThreat(next, h.threat, content);
  const rng = createRng(next.rngState).fork(`hostage:${c.year}.${c.season}.${c.week}:${royalId}`);
  next.family.push({
    id: royal.id,
    kingdomId,
    age: royal.age,
    profile: structuredClone(royal.profile!),
    affinity: rng.int(h.affinity[0], h.affinity[1]),
    joinedBy: "hostage",
    grudge: true,
    joinedAt: { ...c },
  });
  const kingdom = next.kingdoms[kingdomId]!;
  kingdom.royals = kingdom.royals.filter((r) => r.id !== royalId);
  // 그 공주에게 하던 구애는 끝난다.
  const news: NewsItem[] =
    next.courtship?.royalId === royalId ? interruptCourtship(next, kingdomId) : [];
  news.push({
    id: `news-${c.year}-${c.season}-hostage-${royalId}`,
    when: { ...c },
    kind: "person",
    textKey: "news.person.hostage",
    params: { kingdom: kingdomId, name: royal.profile!.name },
    confirmed: true,
    wrong: false,
  });
  addNews(next, news, c);
  return ok(next);
}
