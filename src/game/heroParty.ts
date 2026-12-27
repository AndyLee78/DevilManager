import type { Content } from "@content/schema";
import type { GameState, GeneralState, HeroRaidState, KingdomState, UnitState } from "./types";
import { generalFromAbility, statsFromAbility } from "./units";

/**
 * 용사 파티의 신상(T118). 누가 오는지(이름, 직업, 초상)는 소식과 함께 알려지고, 능력과 칸은 정찰해야 안다.
 * 용사는 데이터의 고정 인물이다. 이름은 문자열 `hero.{id}`에 있어 상태에는 id만 남는다.
 */

/** 정찰 대상으로서의 용사 파티(COALITION_ID와 같은 자리). */
export const HEROES_ID = "heroes";

type Party = Content["campaign"]["heroRaid"]["parties"][number];
export type HeroMember = Party["members"][number];

export function heroMember(id: string, content: Content): HeroMember | undefined {
  for (const p of content.campaign.heroRaid.parties) {
    const m = p.members.find((x) => x.id === id);
    if (m !== undefined) return m;
  }
  return undefined;
}

/** 그 용사가 든 파티. */
export function heroParty(id: string, content: Content): Party | undefined {
  return content.campaign.heroRaid.parties.find((p) => p.members.some((m) => m.id === id));
}

/** 이번에 오는 용사. 칸의 순서가 새지 않게 파티의 순서로 세운다. */
export function heroesComing(raid: HeroRaidState, content: Content): HeroMember[] {
  const come = new Set(Object.values(raid.cells));
  const party = content.campaign.heroRaid.parties.find((p) => p.id === raid.party);
  return party?.members.filter((m) => come.has(m.id)) ?? [];
}

/** 소식을 들은 용사 원정. 떠난 것을 아직 모르면 undefined다. 화면은 이것으로만 용사를 읽는다. */
export function knownRaid(state: GameState): HeroRaidState | undefined {
  return state.heroRaid?.phase === "hidden" ? undefined : state.heroRaid;
}

/** 리포트의 투영(projectReport)에 넘기는 용사 파티. 한 사람이 부대 하나이자 장군 하나다. 이름 자리에는 id가 든다. */
export function heroCamp(raid: HeroRaidState, content: Content): KingdomState {
  const h = content.campaign.heroRaid;
  const come = heroesComing(raid, content);
  return {
    id: HEROES_ID,
    units: come.map((m): UnitState => ({
      id: m.id,
      name: m.id,
      troop: h.jobs[m.job],
      stats: statsFromAbility(h.jobs[m.job], m.ability, content),
      foundStat: m.ability,
      cohesion: h.cohesion,
      aptitudeBonus: {},
      drill: null,
    })),
    generals: come.map((m): GeneralState => ({
      ...generalFromAbility({ id: m.id, name: m.id, ability: m.ability, naturalRow: "F" }, content),
      portraitId: m.portrait,
    })),
    formation: { cells: { ...raid.cells }, reserves: [] },
    lastTactic: "bulwark",
    royals: [],
    royalSeq: 0,
  };
}
