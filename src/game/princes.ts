import type { Content, KingdomDef } from "@content/schema";
import { createRng, type Rng } from "@engine/rng";
import { activeGenerals, isSlacking } from "./generals";
import { hasHostageFrom } from "./hostageEffects";
import { nameBookOf, princeProfile, traitRow } from "./royals";
import { isRuined } from "./territory";
import type {
  Clock,
  GameState,
  GeneralState,
  KingdomState,
  NewsItem,
  PrinceProfile,
  Royal,
} from "./types";

/**
 * 왕자(T143, 기획서 17.1절, 18장).
 * - 18세가 되면 신상이 생긴다: 이름, 혈통 특성, 능력. 오라는 없다.
 * - 충성 교섭(courtship.ts, 구애와 자리·기간·예물을 나눠 쓴다)이 끝나면 충성을 안고 장군 명부에 든다.
 * - 볼모(hostage.ts)로 오면 충성 20에서 시작하고, 50을 넘어야 부대를 이끈다.
 * - 충성이 낮으면 태업하고(generals.ts의 isSlacking), 더 낮으면 출신 속국으로 망명한다.
 * 충성이 오르내리는 까닭과 크기는 임시다. TODO(Q-098)
 * 상태를 바꾸는 함수는 state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다).
 */

/** 신상이 있는 왕자. */
export type AdultPrince = Royal & { prince: PrinceProfile };

export function adultPrince(
  state: Pick<GameState, "kingdoms">,
  kingdomId: string,
  royalId: string,
): AdultPrince | undefined {
  return state.kingdoms[kingdomId]?.royals.find(
    (r): r is AdultPrince => r.id === royalId && r.sex === "m" && r.prince !== undefined,
  );
}

export function adultPrincesOf(kingdom: Pick<KingdomState, "royals">): AdultPrince[] {
  return kingdom.royals.filter((r): r is AdultPrince => r.sex === "m" && r.prince !== undefined);
}

export function adultPrinces(state: Pick<GameState, "kingdoms">, kingdomId: string): AdultPrince[] {
  const kingdom = state.kingdoms[kingdomId];
  return kingdom === undefined ? [] : adultPrincesOf(kingdom);
}

/**
 * 성년이 된 왕자의 신상을 만든다. 게임 시드와 왕족 id에서만 뽑으므로 게임 rng는 그대로이고,
 * 같은 판에서는 언제 만들어도 같은 사람이 나온다(세이브 25 → 26도 이것을 쓴다).
 */
export function growPrince(
  state: GameState,
  royal: Royal,
  def: KingdomDef,
  content: Content,
  book = nameBookOf(state),
): void {
  const rng = createRng(state.seed).fork(`prince:${royal.id}`);
  royal.prince = princeProfile(def, content, book, rng);
}

/** 신상이 없는 성년 왕자를 모두 채운다(마이그레이션). */
export function fillPrinces(state: GameState, content: Content): void {
  const book = nameBookOf(state);
  for (const def of content.kingdoms) {
    if (isRuined(state, def.id)) continue;
    for (const r of state.kingdoms[def.id]?.royals ?? []) {
      if (r.sex !== "m" || r.age < content.campaign.royals.adultAge) continue;
      if (r.prince === undefined) growPrince(state, r, def, content, book);
    }
  }
}

/** 장군이 된 왕자. id는 왕족 명부의 id 그대로다. */
export function princeGeneral(
  royal: AdultPrince,
  kingdomId: string,
  loyalty: number,
  content: Content,
): GeneralState {
  const p = royal.prince;
  return {
    id: royal.id,
    name: p.name,
    age: royal.age,
    stats: { ...p.stats },
    lead: p.lead,
    neg: p.neg,
    naturalRow: traitRow(p.traits[0]!, content),
    loyalty,
    origin: "prince",
    homeland: kingdomId,
    traits: [...p.traits],
    ...(p.portraitId === undefined ? {} : { portraitId: p.portraitId }),
    adaptWeeksLeft: 0,
    retired: false,
  };
}

/** 교섭을 마친 왕자의 시작 충성(30~80): 속국이면 높고, 그 나라의 볼모를 잡고 있으면 낮다. */
export function rollStartLoyalty(
  state: GameState,
  kingdomId: string,
  vassal: boolean,
  content: Content,
  rng: Rng,
): number {
  const [lo, hi] = startLoyaltyRange(state, kingdomId, vassal, content);
  return rng.int(lo, hi);
}

/** 지금 조건에서 나올 시작 충성의 구간. 화면이 교섭 전에 보인다(T144). */
export function startLoyaltyRange(
  state: GameState,
  kingdomId: string,
  vassal: boolean,
  content: Content,
): [number, number] {
  const p = content.campaign.prince;
  const [lo, hi] = vassal ? p.vassalLoyalty : p.freeLoyalty;
  const held = hasHostageFrom(state, kingdomId) ? p.hostageHeld : 0;
  return [lo + held, hi + held];
}

export type PrinceNews =
  "princeAdult" | "princeLeft" | "princeHostage" | "princeDefected" | "princeSworn";

export function princeNews(
  key: PrinceNews,
  person: { id: string; name: string },
  kingdomId: string,
  when: Clock,
): NewsItem {
  return {
    id: `news-${when.year}-${when.season}-${key}-${person.id}`,
    when: { ...when },
    kind: "person",
    textKey: `news.person.${key}`,
    params: { kingdom: kingdomId, name: person.name },
    confirmed: true,
    wrong: false,
  };
}

function lower(g: GeneralState, amount: number): void {
  g.loyalty = Math.max(0, (g.loyalty ?? 0) + amount);
}

/** 다음 계절 끝의 충성(파산과 승리는 빼고 본다). 계절 끝 처리와 화면의 예고가 함께 쓴다. */
function settledLoyalty(state: GameState, g: GeneralState, content: Content): number {
  const p = content.campaign.prince;
  let loyalty = g.loyalty ?? 0;
  if (g.origin !== "prince" || g.homeland === undefined) return loyalty;
  if (g.hostage === true && loyalty <= p.hostageLeadAbove) loyalty += p.hostagePerSeason;
  const home = state.territories[g.homeland];
  const angry =
    home?.status === "vassal" && (home.unrest ?? 0) >= content.campaign.unrest.rebelThreshold;
  return angry ? Math.max(0, loyalty + p.unrestPerSeason) : loyalty;
}

/** 이대로 계절을 넘기면 출신 속국으로 돌아가는가. */
function wouldDefect(state: GameState, g: GeneralState, loyalty: number, content: Content) {
  return (
    g.origin === "prince" &&
    g.homeland !== undefined &&
    state.territories[g.homeland]?.status === "vassal" &&
    loyalty < content.campaign.prince.leaveBelow
  );
}

/** 충성이 위험한 장군(T144). 본부의 「기다리는 일」이 알린다. */
export interface LoyaltyRisk {
  general: GeneralState;
  /** leave: 이대로면 이번 계절 끝에 떠난다. slack: 지금 태업 중이다. soon: 이대로면 다음 계절에 태업한다. */
  kind: "leave" | "slack" | "soon";
}

export function loyaltyRisks(state: GameState, content: Content): LoyaltyRisk[] {
  const out: LoyaltyRisk[] = [];
  for (const general of activeGenerals(state.player.generals)) {
    if (general.loyalty === undefined) continue;
    const next = settledLoyalty(state, general, content);
    if (wouldDefect(state, general, next, content)) out.push({ general, kind: "leave" });
    else if (isSlacking(general, content)) out.push({ general, kind: "slack" });
    else if (next < content.campaign.market.loyalty.slackBelow) out.push({ general, kind: "soon" });
  }
  return out;
}

/**
 * 계절 끝(교섭 앞이라 이번 계절에 든 왕자는 다음 계절부터 받는다).
 * - 볼모로 온 왕자는 부대를 이끌 수 있을 때까지 계절마다 마음을 연다.
 * - 출신 속국의 불만이 반란 문턱 이상이면 충성이 깎인다.
 * - 충성이 leaveBelow 아래이고 출신이 속국이면 그 왕조의 장군으로 돌아간다.
 */
export function settlePrinces(state: GameState, content: Content, arrives: Clock): NewsItem[] {
  const news: NewsItem[] = [];
  for (const g of [...state.player.generals]) {
    if (g.origin !== "prince" || g.retired || g.homeland === undefined) continue;
    g.loyalty = settledLoyalty(state, g, content);
    if (!wouldDefect(state, g, g.loyalty, content)) continue;
    defect(state, g, g.homeland);
    news.push(princeNews("princeDefected", g, g.homeland, arrives));
  }
  return news;
}

/** 출신 속국의 왕조로 돌아간다. 장군 없는 부대 가운데 연대가 가장 높은 부대를 맡는다. */
function defect(state: GameState, g: GeneralState, homeland: string): void {
  for (const u of state.player.units) if (u.generalId === g.id) delete u.generalId;
  state.player.generals = state.player.generals.filter((x) => x.id !== g.id);
  const kingdom = state.kingdoms[homeland]!;
  const back = structuredClone(g);
  delete back.loyalty;
  delete back.hostage;
  back.adaptWeeksLeft = 0;
  kingdom.generals.push(back);
  const host = kingdom.units
    .filter((u) => u.generalId === undefined)
    .sort((a, b) => b.cohesion - a.cohesion || a.id.localeCompare(b.id))[0];
  if (host !== undefined) host.generalId = back.id;
}

/**
 * 멸망의 왕족 단계(기획서 18장). 이미 우리 장군인 그 나라 왕자는 충성이 깎이고,
 * 명부에 남은 성년 왕자는 충성 맹세, 망명, 소멸 가운데 하나로 정리된다(비율은 왕국 장군과 같다).
 * 명부는 부르는 쪽이 비운다. rng는 갈라 받아 다른 단계의 난수가 바뀌지 않는다.
 */
export function settleRuinedPrinces(
  state: GameState,
  kingdomId: string,
  content: Content,
  rng: Rng,
): NewsItem[] {
  const c = content.campaign.conquest;
  for (const g of state.player.generals) {
    if (g.origin === "prince" && !g.retired && g.homeland === kingdomId) {
      lower(g, content.campaign.prince.homeRuined);
    }
  }
  const news: NewsItem[] = [];
  for (const royal of adultPrinces(state, kingdomId)) {
    if (rng.fork(royal.id).next() >= c.generalFate.surrender) continue;
    const g = princeGeneral(royal, kingdomId, c.surrenderLoyalty, content);
    state.player.generals.push(g);
    news.push(princeNews("princeSworn", g, kingdomId, state.clock));
  }
  return news;
}
