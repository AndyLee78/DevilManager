import type { Content } from "@content/schema";
import type { Rng } from "@engine/rng";
import { activeGenerals, isSlacking } from "./generals";
import { currentRank, rankAtLeast } from "./levels";
import { lineageDef } from "./lineage";
import { traitRow } from "./royals";
import type { Clock, GameState, GeneralState, NewsItem, TraitId } from "./types";

/**
 * 혈통 각성(T146, 기획서 16.1절). 병사의 각성(generals.ts, origin "awakened")과 다른 일이다.
 * - 대악마부터, 부모가 같은 특성을 지닌 아이는 태어날 때 판정한다(birth.ts).
 * - 군주의 출신과 같은 특성을 지닌 어른 장군(왕자, 가문의 자식)은 시련 던전을 이겼을 때 판정한다(Q-092 A).
 * - 깨어난 특성은 bloodTrait에 남는다. 전투 효과는 엔진의 일이다(데이터 명세 5.6).
 */

/** 군주의 등급이 혈통 각성을 여는가. */
export function bloodOpen(state: GameState, content: Content): boolean {
  return rankAtLeast(currentRank(state, content).id, content.campaign.bloodline.minRank, content);
}

export function bloodRoll(rng: Rng, content: Content): boolean {
  return rng.chance(content.campaign.bloodline.chance);
}

/** 깨어난 특성이 자연으로 만드는 열. 비술은 열 대신 정신이 오른다. */
export function fixesRow(trait: TraitId): boolean {
  return trait !== "arcana";
}

/** 장군의 피를 깨운다. 창성·성채·기마는 그 열의 자연 적성, 비술은 정신이 붙는다. 장군을 직접 바꾼다. */
export function awakenBlood(g: GeneralState, trait: TraitId, content: Content): void {
  g.bloodTrait = trait;
  if (fixesRow(trait)) g.naturalRow = traitRow(trait, content);
  else {
    const { arcanaMind } = content.campaign.bloodline;
    g.stats.mind = Math.min(content.campaign.birth.statCap, g.stats.mind + arcanaMind);
  }
}

/** 군주와 같은 특성이 아직 잠들어 있는 왕자와 가문의 자식. 은퇴한 사람은 뺀다. */
export function sleepingBlood(generals: readonly GeneralState[], trait: TraitId): GeneralState[] {
  return activeGenerals(generals).filter(
    (g) =>
      (g.origin === "prince" || g.origin === "family") &&
      g.bloodTrait === undefined &&
      g.traits?.includes(trait) === true,
  );
}

/**
 * 이 부대들을 이끌고 시련 던전에 들어가면 판정을 받을 장군. 등급이 모자라면 없다.
 * 태업하는 장군은 전투를 돕지 않으므로 뺀다.
 */
export function bloodCandidates(
  state: GameState,
  unitIds: Iterable<string>,
  content: Content,
): GeneralState[] {
  if (!bloodOpen(state, content)) return [];
  const { trait } = lineageDef(state.lord.lineage, content);
  const ids = new Set(unitIds);
  const leaders = new Set(
    state.player.units.flatMap((u) => (ids.has(u.id) && u.generalId ? [u.generalId] : [])),
  );
  return sleepingBlood(state.player.generals, trait).filter(
    (g) => leaders.has(g.id) && !isSlacking(g, content),
  );
}

/**
 * 시련 던전을 이긴 뒤의 판정. candidates는 싸우기 전의 bloodCandidates다. 화면이 알린 사람과 같아진다.
 * 싸우다 죽은 장군은 빠진다. 장군마다 rng를 갈라 쓴다. state를 직접 바꾼다.
 */
export function rollBloodTrial(
  state: GameState,
  candidates: readonly GeneralState[],
  content: Content,
  rng: Rng,
): { awakened: GeneralState[]; news: NewsItem[] } {
  const { trait } = lineageDef(state.lord.lineage, content);
  const ids = new Set(candidates.map((g) => g.id));
  const awakened = sleepingBlood(state.player.generals, trait).filter(
    (g) => ids.has(g.id) && bloodRoll(rng.fork(`blood:${g.id}`), content),
  );
  for (const g of awakened) awakenBlood(g, trait, content);
  return { awakened, news: awakened.map((g) => bloodNews(g, trait, state.clock)) };
}

function bloodNews(g: GeneralState, trait: TraitId, when: Clock): NewsItem {
  return {
    id: `news-${when.year}-${when.season}-bloodAwakened-${g.id}`,
    when: { ...when },
    kind: "person",
    textKey: "news.person.bloodAwakened",
    params: { name: g.name, trait },
    confirmed: true,
    wrong: false,
  };
}

/** 방금 피가 깨어난 사람(각성 장면). child면 깨어난 채 태어난 아이다. */
export interface Awakening {
  id: string;
  name: string;
  trait: TraitId;
  child?: true;
}

/** 두 상태 사이에 깨어난 사람. 깨어난 채 어른이 된 아이나 새로 든 장군은 세지 않는다. */
export function newAwakenings(prev: GameState, next: GameState): Awakening[] {
  const asleep = new Set(
    prev.player.generals.filter((g) => g.bloodTrait === undefined).map((g) => g.id),
  );
  const born = new Set((prev.children ?? []).map((c) => c.id));
  return [
    ...next.player.generals.flatMap((g) =>
      g.bloodTrait !== undefined && asleep.has(g.id)
        ? [{ id: g.id, name: g.name, trait: g.bloodTrait }]
        : [],
    ),
    ...(next.children ?? []).flatMap((c) =>
      c.bloodTrait !== undefined && !born.has(c.id)
        ? [{ id: c.id, name: c.name, trait: c.bloodTrait, child: true as const }]
        : [],
    ),
  ];
}
