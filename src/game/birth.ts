import { chronicle } from "./chronicle";
import type { Content } from "@content/schema";
import type { StatBlock, StatId } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import { bloodOpen, bloodRoll } from "./bloodline";
import { lineageDef, lordStats } from "./lineage";
import { manorLevel } from "./family";
import { personName } from "./names";
import { nameBookOf, traitStats } from "./royals";
import type { Child, Clock, FamilyMember, GameState, NewsItem, TraitId } from "./types";

/**
 * 출생과 시드(4단계 T43, 기획서 16장·16.2절).
 * 2026-12-07 개정: 해마다 판정하지 않는다. 부부의 시간(coupleTime.ts)을 쓰는 순간 그 배우자 한 명만
 * 상성의 확률로 판정한다. 관계 품질은 그 순간의 친밀이다.
 * 시드[능력] = (군주 + 배우자) / 2 × 혈통 계수 × 관계 품질 × 무작위, 상한 statCap.
 * state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];

export type BirthSkip = "unmarried" | "age" | "children" | "recentBirth" | "capacity" | "affinity";

/** 계절의 순번(연도 × 4 + 계절). 평시 1년은 계절 4번(기획서 3장, 구조 상수). */
function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

type Band = Content["campaign"]["birth"]["bands"][number];

/** 친밀의 구간. 첫 하한 미만이면 undefined(부부의 시간을 쓸 수 없다). */
export function birthBand(affinity: number, content: Content): Band | undefined {
  let found: Band | undefined;
  for (const b of content.campaign.birth.bands) if (affinity >= b.min) found = b;
  return found;
}

/** 지금 저택의 아이 정원. 등급이 표보다 높으면 표의 마지막 값(Q-027). */
export function childCap(state: Pick<GameState, "player">, content: Content): number {
  const caps = content.campaign.birth.childrenByManor;
  return caps[Math.min(manorLevel(state), caps.length) - 1]!;
}

/** 이 배우자와 부부의 시간을 쓸 수 없는 출생 쪽 이유. 쓸 수 있으면 undefined. */
export function birthSkip(
  state: GameState,
  spouse: FamilyMember,
  content: Content,
): BirthSkip | undefined {
  const b = content.campaign.birth;
  const children = state.children ?? [];
  if (spouse.marriedAt === undefined) return "unmarried";
  if (spouse.age >= b.spouseMaxAge) return "age";
  const own = children.filter((c) => c.motherId === spouse.id);
  if (own.length >= b.maxChildren) return "children";
  const now = seasonIndex(state.clock);
  if (own.some((c) => now - seasonIndex(c.bornAt) < b.recentSeasons)) return "recentBirth";
  if (children.length >= childCap(state, content)) return "capacity";
  if (birthBand(spouse.affinity, content) === undefined) return "affinity";
  return undefined;
}

/** 관계 품질의 범위: 원한이 남아 있으면 grudgeQuality, 아니면 지금 친밀 구간의 범위. */
export function qualityRange(spouse: FamilyMember, content: Content): readonly [number, number] {
  const b = content.campaign.birth;
  if (spouse.grudge === true) return b.grudgeQuality;
  const band = birthBand(spouse.affinity, content);
  if (band === undefined) throw new Error(`no birth band for affinity ${spouse.affinity}`);
  return band.quality;
}

/** 군주의 혈통 특성(출신의 특성). */
export function lordTrait(state: Pick<GameState, "lord">, content: Content): TraitId {
  return lineageDef(state.lord.lineage, content).trait;
}

/** 양쪽이 같은 혈통 특성. 없으면 undefined. */
export function sharedTrait(
  state: Pick<GameState, "lord">,
  spouse: FamilyMember,
  content: Content,
): TraitId | undefined {
  const t = lordTrait(state, content);
  return spouse.profile.traits.includes(t) ? t : undefined;
}

/**
 * 능력마다의 혈통 계수: 같은 특성이 가리키는 능력은 lineageBoth, 한쪽 특성이 가리키는 능력은 lineageOne,
 * 나머지 1. 통솔·교섭은 특성이 가리키지 않으므로 1이다(Q-027).
 */
export function lineageFactors(
  state: Pick<GameState, "lord">,
  spouse: FamilyMember,
  content: Content,
): Record<StatId, number> {
  const b = content.campaign.birth;
  const shared = sharedTrait(state, spouse, content);
  const both = new Set(shared === undefined ? [] : traitStats(shared, content));
  const one = new Set(
    [lordTrait(state, content), ...spouse.profile.traits].flatMap((t) => traitStats(t, content)),
  );
  return Object.fromEntries(
    STATS.map((s) => [s, both.has(s) ? b.lineageBoth : one.has(s) ? b.lineageOne : 1]),
  ) as Record<StatId, number>;
}

/** 시드. 관계 품질은 호출하는 쪽이 뽑아 넘긴다. 능력마다 무작위를 따로 뽑는다. */
export function childSeed(
  state: Pick<GameState, "lord">,
  spouse: FamilyMember,
  quality: number,
  content: Content,
  rng: Rng,
): Child["seed"] {
  const b = content.campaign.birth;
  const lord = lordStats(state, content);
  const factors = lineageFactors(state, spouse, content);
  const one = (a: number, c: number, factor: number) =>
    Math.min(b.statCap, ((a + c) / 2) * factor * quality * rng.uniform(b.roll[0], b.roll[1]));
  const stats = Object.fromEntries(
    STATS.map((s) => [s, one(lord.stats[s], spouse.profile.stats[s], factors[s])]),
  ) as StatBlock;
  return {
    stats,
    lead: one(lord.lead, spouse.profile.lead, 1),
    neg: one(lord.neg, spouse.profile.neg, 1),
  };
}

/** 혈통 특성 유전: 같으면 확정. 아니면 부모 특성마다 traitInherit, 붙은 것 중 하나, 없으면 없다. */
export function inheritTraits(
  state: Pick<GameState, "lord">,
  spouse: FamilyMember,
  content: Content,
  rng: Rng,
): TraitId[] {
  const shared = sharedTrait(state, spouse, content);
  if (shared !== undefined) return [shared];
  const p = content.campaign.birth.traitInherit;
  const hits = [lordTrait(state, content), ...spouse.profile.traits].filter(() => rng.chance(p));
  if (hits.length === 0) return [];
  return [hits[rng.int(0, hits.length - 1)]!];
}

/** 한 배우자의 아이. 판정은 끝났다고 본다. */
export function bear(state: GameState, spouse: FamilyMember, content: Content, rng: Rng): Child {
  const b = content.campaign.birth;
  const [lo, hi] = qualityRange(spouse, content);
  const quality = rng.uniform(lo, hi);
  const seed = childSeed(state, spouse, quality, content, rng);
  const traits = inheritTraits(state, spouse, content, rng);
  // 혈통 각성(16.1절): 갈라 뽑으므로 뒤의 난수는 그대로다.
  const shared = bloodOpen(state, content) ? sharedTrait(state, spouse, content) : undefined;
  const awakened = shared !== undefined && bloodRoll(rng.fork("blood"), content);
  let personal: Child["personal"];
  if (spouse.grudge === true) {
    if (rng.chance(b.distrust)) personal = "distrust";
  } else if (quality >= b.positive.minQuality && rng.chance(b.positive.chance)) {
    personal = "positive";
  }
  const sex: Child["sex"] = rng.chance(b.girlShare) ? "f" : "m";
  const culture = lineageDef(state.lord.lineage, content).culture;
  const n = (state.children ?? []).filter((c) => c.motherId === spouse.id).length + 1;
  return {
    id: `${spouse.id}-c${n}`,
    motherId: spouse.id,
    name: personName(content, nameBookOf(state), rng, culture, sex),
    sex,
    age: 0,
    bornAt: { ...state.clock },
    traits,
    ...(awakened ? { bloodTrait: shared } : {}),
    seed,
    ...(personal === undefined ? {} : { personal }),
    shownRange: b.shownRange,
  };
}

/** 해마다 봄(시계가 봄으로 넘어간 직후): 가문 사람의 나이 +1. */
export function ageFamily(state: GameState): void {
  for (const m of state.family) m.age += 1;
}

/**
 * 출생 판정 한 번: 확률 chance에 맞으면 아이를 가문에 넣고 출생 소식을 돌려준다(그 계절, 확인된 사실).
 * 판정 제외는 호출하는 쪽이 이미 보았다고 본다.
 */
export function rollBirth(
  state: GameState,
  spouse: FamilyMember,
  chance: number,
  content: Content,
  rng: Rng,
): { child: Child; news: NewsItem } | undefined {
  if (!rng.chance(chance)) return undefined;
  const now = state.clock;
  const child = bear(state, spouse, content, rng);
  state.children = [...(state.children ?? []), child];
  chronicle(state, "born", {
    people: [child, { id: spouse.id, name: spouse.profile.name }],
  });
  return {
    child,
    news: {
      id: `news-${now.year}-${now.season}-birth-${child.id}`,
      when: { ...now },
      kind: "person",
      textKey: child.bloodTrait === undefined ? "news.person.birth" : "news.person.birthBlood",
      params: {
        name: spouse.profile.name,
        child: child.name,
        ...(child.bloodTrait === undefined ? {} : { trait: child.bloodTrait }),
      },
      confirmed: true,
      wrong: false,
    },
  };
}
