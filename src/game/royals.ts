import type { Content, CultureId, KingdomDef } from "@content/schema";
import type { Row, StatBlock, StatId } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import { createNameBook, personName, type NameBook } from "./names";
import { growPrince, princeNews } from "./princes";
import { isRuined } from "./territory";
import type {
  FamilyMember,
  MarketState,
  GameState,
  KingdomState,
  NewsItem,
  PrinceProfile,
  Royal,
  RoyalProfile,
  TraitId,
} from "./types";

/**
 * 왕족 명부(4단계 T38, 기획서 15.2절).
 * - 시작: 왕국마다 성년 공주 0~2명, 성년 전 왕족 1~3명.
 * - 해마다 봄: 나이 +1 → 떠남(30세) → 성년(18세, 공주만 신상을 만든다) → 출생(15%).
 * - 멸망한 왕조는 출생하지 않고, 명부를 비운다(conquest.ts의 royals 단계).
 * state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const TRAITS: readonly TraitId[] = ["spear", "fortress", "arcana", "riding"];

function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[rng.int(0, items.length - 1)];
  if (item === undefined) throw new Error("pick from empty list");
  return item;
}

function kingdomDef(id: string, content: Content): KingdomDef {
  const def = content.kingdoms.find((k) => k.id === id);
  if (def === undefined) throw new Error(`unknown kingdom ${id}`);
  return def;
}

/**
 * 왕국 문화의 혈통 특성: 문화 목록 순서대로 처음 맞는 출신의 특성(5.1절 표의 「같은 특성을 가진 문화」).
 * 혈족의 땅이 아니었던 문화뿐이면 undefined(Q-025).
 */
export function cultureTrait(
  cultures: readonly CultureId[],
  content: Content,
): TraitId | undefined {
  for (const c of cultures) {
    const l = content.campaign.lineages.find((x) => x.culture === c);
    if (l !== undefined) return l.trait;
  }
  return undefined;
}

/** 혈통 특성이 가리키는 능력: 같은 특성 출신의 군주 프로필 주 능력(16.2절, Q-025). */
export function traitStats(trait: TraitId, content: Content): readonly StatId[] {
  const l = content.campaign.lineages.find((x) => x.trait === trait);
  const troop = content.troops.find((t) => t.id === l?.profileTroop);
  if (troop === undefined) throw new Error(`no stats for trait ${trait}`);
  return troop.mainStats;
}

/** 혈통 특성이 가리키는 열. 측면은 성년 의식과 같이 education.flankRow로 본다. */
export function traitRow(trait: TraitId, content: Content): Row {
  const l = content.campaign.lineages.find((x) => x.trait === trait);
  const natural = content.troops.find((t) => t.id === l?.profileTroop)?.natural;
  return natural === undefined || natural === "flank"
    ? content.campaign.education.flankRow
    : natural;
}

/** 공주의 표시 능력: 주 능력 3개의 평균(장군과 같은 방식). */
export function royalAbility(p: Pick<RoyalProfile, "traits" | "stats">, content: Content): number {
  const mains = traitStats(p.traits[0]!, content);
  return mains.reduce((a, s) => a + p.stats[s], 0) / mains.length;
}

/** 한 판에 이미 쓰인 이름으로 이름 책을 만든다. 성년 때 새 이름이 겹치지 않게 한다. */
export function nameBookOf(state: GameState): NameBook {
  const book = createNameBook();
  const armies = [state.player, ...Object.values(state.kingdoms)];
  for (const a of armies) {
    for (const u of a.units) book.used.add(u.name);
    for (const g of a.generals) book.used.add(g.name);
  }
  for (const k of Object.values(state.kingdoms)) {
    for (const r of k.royals) {
      const name = r.profile?.name ?? r.prince?.name;
      if (name !== undefined) book.used.add(name);
    }
  }
  // 세이브 3 → 4 마이그레이션 때는 가문 칸이 아직 없다.
  for (const m of (state.family as FamilyMember[] | undefined) ?? []) book.used.add(m.profile.name);
  for (const c of state.children ?? []) book.used.add(c.name);
  // 세이브 7 → 8 마이그레이션 전에는 시장 칸이 없다.
  const market = state.market as MarketState | undefined;
  for (const l of [...(market?.listings ?? []), ...(market?.disbanded ?? [])]) {
    book.used.add(l.unit.name);
  }
  return book;
}

/** 성년이 되는 순간의 신상: 이름, 혈통 특성(문화 + 개인 변이), 오라(공주만), 능력. */
function rollProfile(
  def: KingdomDef,
  sex: Royal["sex"],
  content: Content,
  book: NameBook,
  rng: Rng,
): PrinceProfile & { aura?: RoyalProfile["aura"] } {
  const r = content.campaign.royals;
  // 혈족의 땅이 아니었던 문화뿐인 왕국(사엘·메리단·오스테라·이스파렌)은 기획서에 혈통 특성이 없다.
  // TODO(Q-031): 임시로 혈족의 네 특성 중 하나를 사람마다 뽑는다.
  const own = cultureTrait(def.cultures, content) ?? pick(rng, TRAITS);
  const traits: TraitId[] = [own];
  if (rng.chance(r.variantChance)) {
    traits.push(
      pick(
        rng,
        TRAITS.filter((t) => t !== own),
      ),
    );
  }
  const name = personName(content, book, rng, pick(rng, def.cultures), sex);
  const aura = sex === "f" ? pick(rng, r.auras) : undefined;
  const [lo, hi] = r.mainAbility[def.size];
  const ability = rng.int(lo, hi);
  const off = content.balance.unit.offStatMult;
  const mains = new Set(traitStats(own, content));
  const stats = Object.fromEntries(
    STATS.map((s) => [s, mains.has(s) ? ability : ability * off]),
  ) as StatBlock;
  return {
    name,
    traits,
    ...(aura === undefined ? {} : { aura }),
    stats,
    lead: ability * off,
    neg: ability * off,
  };
}

export function makeProfile(
  def: KingdomDef,
  content: Content,
  book: NameBook,
  rng: Rng,
): RoyalProfile {
  return rollProfile(def, "f", content, book, rng) as RoyalProfile;
}

/** 성년 왕자의 신상(T143). 공주와 같은 규칙이고 오라만 없다. */
export function princeProfile(
  def: KingdomDef,
  content: Content,
  book: NameBook,
  rng: Rng,
): PrinceProfile {
  return rollProfile(def, "m", content, book, rng);
}

function newRoyal(
  kingdom: KingdomState,
  sex: Royal["sex"],
  age: number,
  profile?: RoyalProfile,
): Royal {
  kingdom.royalSeq += 1;
  return {
    id: `${kingdom.id}-r${kingdom.royalSeq}`,
    sex,
    age,
    ...(profile === undefined ? {} : { profile }),
  };
}

function rollSex(rng: Rng, content: Content): Royal["sex"] {
  return rng.chance(content.campaign.royals.princessShare) ? "f" : "m";
}

/**
 * 시작 명부. 왕국마다 rng를 갈라 쓴다. 이미 명부가 있는 왕국은 건드리지 않는다.
 * `only`를 주면 그 왕국만 채운다(세이브 5 → 6에서 새로 생긴 왕국).
 */
export function seedRoyals(
  state: GameState,
  content: Content,
  rng: Rng,
  book: NameBook,
  only?: ReadonlySet<string>,
) {
  const s = content.campaign.royals.start;
  for (const def of content.kingdoms) {
    const kingdom = state.kingdoms[def.id];
    if (kingdom === undefined || kingdom.royals.length > 0 || isRuined(state, def.id)) continue;
    if (only !== undefined && !only.has(def.id)) continue;
    const kr = rng.fork(def.id);
    const adults = kr.int(s.adultPrincesses[0], s.adultPrincesses[1]);
    for (let i = 0; i < adults; i += 1) {
      const age = kr.int(s.adultAge[0], s.adultAge[1]);
      kingdom.royals.push(newRoyal(kingdom, "f", age, makeProfile(def, content, book, kr)));
    }
    const minors = kr.int(s.minors[0], s.minors[1]);
    for (let i = 0; i < minors; i += 1) {
      const age = kr.int(s.minorAge[0], s.minorAge[1]);
      kingdom.royals.push(newRoyal(kingdom, rollSex(kr, content), age));
    }
  }
}

/**
 * 해마다 봄(시계가 봄으로 넘어간 직후). 왕국마다 rng를 갈라 쓴다.
 * 성년이 된 공주와 떠난 공주는 소식으로 알린다(그 계절에 들어온 확인된 사실).
 */
export function yearlyRoyals(state: GameState, content: Content, rng: Rng): NewsItem[] {
  const r = content.campaign.royals;
  const now = state.clock;
  const news: NewsItem[] = [];
  const book = nameBookOf(state);
  const say = (kind: "royalAdult" | "royalLeft", royal: Royal, kingdomId: string) => {
    news.push({
      id: `news-${now.year}-${now.season}-${kind}-${royal.id}`,
      when: { ...now },
      kind: "person",
      textKey: `news.person.${kind}`,
      params: {
        kingdom: kingdomId,
        ...(royal.profile === undefined ? {} : { name: royal.profile.name }),
      },
      confirmed: true,
      wrong: false,
    });
  };
  for (const id of Object.keys(state.kingdoms).sort()) {
    if (isRuined(state, id)) continue;
    const kingdom = state.kingdoms[id]!;
    const def = kingdomDef(id, content);
    const kr = rng.fork(id);
    for (const royal of kingdom.royals) royal.age += 1;
    // 떠남: 4단계에서는 성년 공주가 30세까지 가문에 들지 않으면 국내 귀족과 혼인한다.
    // 성년 왕자도 같은 나이에 빠진다(Q-025).
    const leaving = kingdom.royals.filter((x) => x.age >= r.leaveAge);
    for (const royal of leaving) {
      if (royal.sex === "f") say("royalLeft", royal, id);
      else if (royal.prince !== undefined) {
        const who = { id: royal.id, name: royal.prince.name };
        news.push(princeNews("princeLeft", who, id, now));
      }
    }
    kingdom.royals = kingdom.royals.filter((x) => x.age < r.leaveAge);
    for (const royal of kingdom.royals) {
      if (royal.age < r.adultAge || royal.sex !== "f" || royal.profile !== undefined) continue;
      royal.profile = makeProfile(def, content, book, kr);
      say("royalAdult", royal, id);
    }
    // 왕자의 신상은 게임 시드에서 따로 뽑는다(T143). 공주와 출생의 난수가 바뀌지 않는다.
    for (const royal of kingdom.royals) {
      if (royal.age < r.adultAge || royal.sex !== "m" || royal.prince !== undefined) continue;
      growPrince(state, royal, def, content, book);
      const who = { id: royal.id, name: royal.prince!.name };
      news.push(princeNews("princeAdult", who, id, now));
    }
    if (kr.chance(r.birthChance)) {
      kingdom.royals.push(newRoyal(kingdom, rollSex(kr, content), 0));
    }
  }
  return news;
}

/** 성년 공주(신상이 있는 공주). */
export function adultPrincesses(kingdom: KingdomState): Royal[] {
  return kingdom.royals.filter((x) => x.sex === "f" && x.profile !== undefined);
}

/** 성년 전 왕족. */
export function minorRoyals(kingdom: KingdomState, content: Content): Royal[] {
  return kingdom.royals.filter((x) => x.age < content.campaign.royals.adultAge);
}
