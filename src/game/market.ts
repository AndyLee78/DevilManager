import { chronicle, syncChronicle } from "./chronicle";
import type { Content, CultureId } from "@content/schema";
import type { Row, TroopId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { perkReady, consumePerk } from "./council";
import { awayOnExpedition } from "./expeditionRoster";
import { barracksCapacity, nextUnitId } from "./facilities";
import { TACTIC_IDS, joinReserves } from "./formation";
import { cultureWeights } from "./kingdomGen";
import { rankAtLeast } from "./levels";
import { personName, unitName } from "./names";
import { assignPortraits } from "./portraits";
import { homeBattleError } from "./homeBattle";
import { fail, ok, type Result } from "./result";
import { nameBookOf } from "./royals";
import { bordersUs, isRuined } from "./territory";
import type {
  Clock,
  ExileListing,
  GameState,
  GeneralState,
  LedgerKind,
  MarketListing,
  NewsItem,
  TacticId,
  UnitState,
} from "./types";
import { generalAbility, generalFromAbility, statsFromAbility, unitAbility } from "./units";
import { garrisonOf, refillFormation } from "./vassal";

/**
 * 이적 시장(5단계 T53). 기획서 12장, 데이터 명세 11.4절. 수치는 campaign.market(초안).
 *
 * - 참가는 market.rank(흉마귀)부터. 매물 상한 능력은 등급에 묶인다(market.abilityCap).
 * - 매물은 계절이 바뀔 때 다시 뽑는다(rollMarket). 게임 rng에서 `market:{year}.{season}`으로 갈라 쓰고
 *   게임 rng는 그대로다. 멸망으로 해산된 부대가 먼저 나오고, 남은 자리는 생성 매물로 채운다.
 *   왕국이 판 부대(T56)는 아직 없다.
 * - 사기·병사 사기·팔기는 계절 방침이라 큰 결정을 쓰지 않는다. 반란 주둔 전투를 기다리면 거부한다.
 * 모든 함수는 입력 상태를 바꾸지 않고 새 상태를 돌려준다(rollMarket과 disbandToMarket은 직접 바꾼다).
 */

/** 시장에 참가할 수 있는가(흉마귀부터). */
export function marketOpen(state: GameState, content: Content): boolean {
  return rankAtLeast(state.lord.rank, content.campaign.market.rank, content);
}

/** 지금 등급의 매물 상한 능력. 참가 전이면 undefined. */
export function marketAbilityCap(state: GameState, content: Content): number | undefined {
  if (!marketOpen(state, content)) return undefined;
  return content.campaign.market.abilityCap[state.lord.rank];
}

/** 부대 가치 = 능력 × (1 + 연대 / valueCohDiv). 기획서 12장: 능력 70 연대 50이면 140. */
export function unitValue(unit: Pick<UnitState, "troop" | "stats" | "cohesion">, content: Content) {
  return unitAbility(unit, content) * (1 + unit.cohesion / content.campaign.market.valueCohDiv);
}

/** 플레이어(사는 쪽)의 문화: 군주 출신 혈족의 문화(4단계 T37). */
export function playerCulture(state: GameState, content: Content): CultureId {
  const l = content.campaign.lineages.find((x) => x.id === state.lord.lineage);
  if (l === undefined) throw new Error(`unknown lineage ${state.lord.lineage}`);
  return l.culture;
}

/** 문화의 전술 성향: 문화 가중치(문화가 둘이면 더한 것)가 가장 큰 전술(같으면 TACTIC 순서가 앞선 것). */
function cultureTactic(cultures: CultureId | readonly CultureId[], content: Content): TacticId {
  const w = cultureWeights(typeof cultures === "string" ? [cultures] : cultures, content);
  let best: TacticId = "bulwark";
  for (const t of TACTIC_IDS) if (w[t] > w[best]) best = t;
  return best;
}

/**
 * 그 문화의 전술 성향이 가장 많이 쓰는 병종(칸 수가 가장 많은 병종, 같으면 모두).
 * TODO(Q-032): 「전술 성향에 맞는 병종」을 이렇게 읽었다. 방벽 사제대, 쐐기 궁대, 날개 경기병.
 */
export function demandedTroops(
  culture: CultureId | readonly CultureId[],
  content: Content,
): TroopId[] {
  const count = new Map<TroopId, number>();
  for (const slot of content.tactics[cultureTactic(culture, content)]) {
    const troop = slot.troop as TroopId;
    count.set(troop, (count.get(troop) ?? 0) + 1);
  }
  const top = Math.max(...count.values());
  return [...count.entries()].filter(([, n]) => n === top).map(([t]) => t);
}

/** 시장 가격과 그 까닭(가치, 문화 수요, 위협도 보정). 사는 쪽은 플레이어다. */
export interface MarketPrice {
  value: number;
  demand: number;
  threat: number;
  price: number;
}

export function listingPrice(
  state: GameState,
  listing: MarketListing,
  content: Content,
): MarketPrice {
  const m = content.campaign.market;
  const value = unitValue(listing.unit, content);
  const demand = demandedTroops(playerCulture(state, content), content).includes(listing.unit.troop)
    ? m.cultureDemand
    : 1;
  const threat = 1 + state.lord.threat / m.threatDiv;
  return { value, demand, threat, price: value * demand * threat };
}

/**
 * 병사만 흩어 사는 값: 시장 가격 × soldierPriceMult. 산 부대(연대 soldierCohesion)를 바로 팔 때 받는 값보다
 * 싸지 않다(Q-113 A). 그래서 사서 되팔아도 이익이 남지 않는다.
 */
export function soldierPrice(state: GameState, listing: MarketListing, content: Content): number {
  const m = content.campaign.market;
  const resale = sellPrice({ ...listing.unit, cohesion: m.soldierCohesion }, content);
  return Math.max(listingPrice(state, listing, content).price * m.soldierPriceMult, resale);
}

/** 자기 부대를 팔아 받는 값: 가치 × sellMult. */
export function sellPrice(
  unit: Pick<UnitState, "troop" | "stats" | "cohesion">,
  content: Content,
): number {
  return unitValue(unit, content) * content.campaign.market.sellMult;
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

/**
 * 용병 매물 비율(T54): 해상·상업 문화(tradeCultures) 왕국이 플레이어 땅에 인접하면 tradeShare, 아니면 share.
 * 멸망한 왕국은 세지 않는다.
 */
export function mercenaryShare(state: GameState, content: Content): number {
  const mc = content.campaign.market.mercenary;
  const near = content.kingdoms.some(
    (k) =>
      !isRuined(state, k.id) &&
      bordersUs(state, k.id, content) &&
      k.cultures.some((c) => mc.tradeCultures.includes(c)),
  );
  return near ? mc.tradeShare : mc.share;
}

/** 매물 능력 구간: generated.ability를 등급 상한으로 자른다. */
function abilityRange(cap: number, content: Content): [number, number] {
  const g = content.campaign.market.generated.ability;
  const hi = Math.min(g[1], cap);
  return [Math.min(g[0], hi), hi];
}

/** 생성 매물 하나. 출처는 멸망하지 않은 왕국, 병종은 그 문화의 전술 성향 칸에서 뽑는다. */
function generatedListing(
  state: GameState,
  id: string,
  cap: number,
  mercShare: number,
  rng: Rng,
  book: ReturnType<typeof nameBookOf>,
  content: Content,
  /** 있으면 이 왕국의 매물만 만든다(동맹국, T148). */
  from?: string,
): MarketListing | undefined {
  const m = content.campaign.market;
  const sources = content.kingdoms.filter(
    (k) => !isRuined(state, k.id) && (from === undefined || k.id === from),
  );
  if (sources.length === 0) return undefined;
  const def = pick(rng, sources);
  const culture = pick(rng, def.cultures);
  const troop = pick(rng, content.tactics[cultureTactic(culture, content)]).troop as TroopId;
  const [lo, hi] = abilityRange(cap, content);
  const ability = rng.int(lo, hi);
  const listing: MarketListing = {
    id,
    kingdomId: def.id,
    culture,
    source: "generated",
    unit: {
      id,
      name: unitName(content, book, rng, culture, troop),
      troop,
      stats: statsFromAbility(troop, ability, content),
      foundStat: ability,
      cohesion: rng.int(m.generated.cohesion[0], m.generated.cohesion[1]),
      aptitudeBonus: {},
      drill: null,
    },
  };
  if (rng.chance(mercShare)) {
    const s = m.mercenary.seasons;
    listing.contract = { seasons: rng.int(s[0], s[1]) };
  }
  return listing;
}

const ROWS: readonly Row[] = ["F", "M", "B"];

/** 망명 장군 매물 하나(T54). 출처는 멸망하지 않은 왕국, 능력은 생성 매물 구간을 등급 상한으로 자른 것. */
function exileListing(
  state: GameState,
  id: string,
  cap: number,
  rng: Rng,
  book: ReturnType<typeof nameBookOf>,
  content: Content,
): ExileListing | undefined {
  const sources = content.kingdoms.filter((k) => !isRuined(state, k.id));
  if (sources.length === 0) return undefined;
  const def = pick(rng, sources);
  const culture = pick(rng, def.cultures);
  const gender = rng.int(0, 1) === 0 ? "m" : "f";
  const [lo, hi] = abilityRange(cap, content);
  const general = exileGeneral(
    id,
    personName(content, book, rng, culture, gender),
    rng.int(lo, hi),
    pick(rng, ROWS),
    content,
  );
  return { id, kingdomId: def.id, culture, general };
}

/** 망명 장군: 충성 exile.loyalty(40)에서 시작한다. */
function exileGeneral(
  id: string,
  name: string,
  ability: number,
  naturalRow: Row,
  content: Content,
): GeneralState {
  return {
    ...generalFromAbility({ id, name, ability, naturalRow }, content),
    origin: "exile",
    loyalty: content.campaign.market.exile.loyalty,
  };
}

/**
 * 이번 계절 매물을 다시 뽑는다. state를 직접 바꾼다. 계절이 바뀐 직후(endSeason)와 새 게임·마이그레이션에서 부른다.
 * 플레이어가 참가하기 전 등급이어도 시장은 돈다(왕국이 사고판다, T56). 그때 매물 상한은 참가 등급(market.rank)의 상한이다.
 */
export function rollMarket(state: GameState, content: Content): void {
  const m0 = content.campaign.market;
  const cap = marketAbilityCap(state, content) ?? m0.abilityCap[m0.rank];
  if (cap === undefined) throw new Error(`market.abilityCap has no ${m0.rank}`);
  const c = state.clock;
  const rng = createRng(state.rngState).fork(`market:${c.year}.${c.season}`);
  const m = content.campaign.market;
  const count = rng.int(m.listings[0], m.listings[1]);
  // 망명 장군(T54): exile.chance로 매물 하나가 장군이다.
  const exile = rng.chance(m.exile.chance);
  const unitSlots = exile ? count - 1 : count;
  const listings: MarketListing[] = [];
  // 해산 부대가 먼저 나온다. 나온 순서는 rng로 섞는다.
  const pool = [...state.market.disbanded];
  const ally = state.alliance?.kingdomId;
  while (listings.length < unitSlots && pool.length > 0) {
    // 동맹국이 내놓은 부대가 먼저 나온다(T148).
    const first = pool.findIndex((l) => l.kingdomId === ally);
    const [taken] = pool.splice(first >= 0 ? first : rng.int(0, pool.length - 1), 1);
    listings.push(taken!);
  }
  state.market.disbanded = pool;
  const book = nameBookOf(state);
  const share = mercenaryShare(state, content);
  for (let i = listings.length; i < unitSlots; i += 1) {
    const id = `m-${c.year}-${c.season}-${i + 1}`;
    // 동맹이면 그 나라 매물이 적어도 하나는 늘 있다.
    const from = listings.some((l) => l.kingdomId === ally) ? undefined : ally;
    const l = generatedListing(state, id, cap, share, rng, book, content, from);
    if (l === undefined) break;
    listings.push(l);
  }
  // 평의회 특전 희귀 매물(T58): 플레이어 상한 + rareListingOverCap 능력의 부대 하나. 용병이 아니다.
  // 플레이어가 시장에 참가하는 등급이 되어야 쓴다. 매물 칸 수와 다른 매물의 rng는 바뀌지 않는다.
  const own = marketAbilityCap(state, content);
  if (own !== undefined && perkReady(state, "rareListing")) {
    const r = createRng(state.rngState).fork(`councilRare:${c.year}.${c.season}`);
    const l = generatedListing(state, `r-${c.year}-${c.season}`, own, 0, r, book, content);
    if (l !== undefined) {
      const ability = own + content.campaign.council.rareListingOverCap;
      l.unit.stats = statsFromAbility(l.unit.troop, ability, content);
      l.unit.foundStat = ability;
      l.rare = true;
      listings.push(l);
      consumePerk(state, "rareListing");
    }
  }
  state.market.listings = listings;
  const x = exile
    ? exileListing(state, `x-${c.year}-${c.season}`, cap, rng, book, content)
    : undefined;
  state.market.exiles = x === undefined ? [] : [x];
}

/**
 * 멸망한 왕국의 부대를 해산 부대로 시장에 넘긴다(T32 멸망 「모든 부대 해산」). state를 직접 바꾼다.
 * 장군은 따라오지 않는다. 문화는 그 왕국의 첫 문화.
 */
export function disbandToMarket(
  state: GameState,
  kingdomId: string,
  units: readonly UnitState[],
  content: Content,
): void {
  const def = content.kingdoms.find((k) => k.id === kingdomId);
  if (def === undefined) return;
  for (const u of units) {
    const unit = structuredClone(u);
    delete unit.generalId;
    unit.drill = null;
    state.market.disbanded.push({
      id: unit.id,
      kingdomId,
      culture: def.cultures[0]!,
      source: "disbanded",
      unit,
    });
  }
}

function addLedger(state: GameState, kind: LedgerKind, amount: number) {
  state.log.push({ when: { ...state.clock }, kind, amount });
  state.tribute += amount;
}

/** 사기 전 공통 검사. 통과하면 매물을 돌려준다. */
function checkBuy(
  state: GameState,
  listingId: string,
  price: (l: MarketListing) => number,
  content: Content,
): Result<MarketListing> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const cap = marketAbilityCap(state, content);
  if (cap === undefined) return fail("rankNoMarket");
  const listing = state.market.listings.find((l) => l.id === listingId);
  if (listing === undefined) return fail("unknownListing");
  if (listing.contract !== undefined) return fail("mercenaryListing");
  const over = listing.rare === true ? content.campaign.council.rareListingOverCap : 0;
  if (unitAbility(listing.unit, content) > cap + over) return fail("marketAbilityCap");
  if (state.player.units.length >= barracksCapacity(state, content)) return fail("barracksFull");
  if (state.tribute < price(listing)) return fail("notEnoughTribute");
  return { ok: true, state: listing };
}

function takeListing(state: GameState, listingId: string): void {
  state.market.listings = state.market.listings.filter((l) => l.id !== listingId);
}

/** 부대 통째로 산다: 연대 × cohesionKeep(내림)을 지니고, 장군은 따라오지 않는다. 병영 정원 안에서만. */
export function buyUnit(state: GameState, listingId: string, content: Content): Result<GameState> {
  const checked = checkBuy(state, listingId, (l) => listingPrice(state, l, content).price, content);
  if (!checked.ok) return checked;
  const listing = checked.state;
  const price = listingPrice(state, listing, content).price;
  const next = structuredClone(state);
  const unit = structuredClone(listing.unit);
  unit.id = nextUnitId(next.player.units);
  unit.cohesion = Math.floor(unit.cohesion * content.campaign.market.cohesionKeep);
  unit.drill = null;
  delete unit.generalId;
  unit.since = next.clock.year;
  next.player.units.push(unit);
  joinReserves(next, unit.id, content);
  takeListing(next, listingId);
  addLedger(next, "market.buy", -price);
  return ok(next);
}

/** 병사만 흩어 산다: 매물 능력 그대로, 연대 soldierCohesion인 새 부대. 병영 정원 안에서만. */
export function buySoldiers(
  state: GameState,
  listingId: string,
  content: Content,
): Result<GameState> {
  const checked = checkBuy(state, listingId, (l) => soldierPrice(state, l, content), content);
  if (!checked.ok) return checked;
  const listing = checked.state;
  const price = soldierPrice(state, listing, content);
  const next = structuredClone(state);
  const unit = structuredClone(listing.unit);
  unit.id = nextUnitId(next.player.units);
  unit.cohesion = content.campaign.market.soldierCohesion;
  unit.aptitudeBonus = {};
  unit.drill = null;
  delete unit.generalId;
  unit.since = next.clock.year;
  next.player.units.push(unit);
  joinReserves(next, unit.id, content);
  takeListing(next, listingId);
  addLedger(next, "market.buy", -price);
  return ok(next);
}

/**
 * 자기 부대를 판다: 가치 × sellMult를 받는다. 원정에 나간 부대(unitAway)와 주둔 부대(garrisoned)는 거부.
 * 붙어 있던 장군은 명부에 남는다. 출전 편성에서 빠진 칸은 남은 부대로 채운다.
 */
export function sellUnit(state: GameState, unitId: string, content: Content): Result<GameState> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  if (!marketOpen(state, content)) return fail("rankNoMarket");
  const unit = state.player.units.find((u) => u.id === unitId);
  if (unit === undefined) return fail("unknownUnit");
  if (unit.mercenary !== undefined) return fail("mercenary");
  if (awayOnExpedition(state, unitId)) return fail("unitAway");
  if (garrisonOf(state, unitId) !== undefined) return fail("garrisoned");
  const next = structuredClone(state);
  next.player.units = next.player.units.filter((u) => u.id !== unitId);
  const f = next.player.formation;
  for (const [cell, id] of Object.entries(f.cells)) {
    if (id === unitId) delete f.cells[cell as keyof typeof f.cells];
  }
  f.reserves = f.reserves.filter((id) => id !== unitId);
  refillFormation(next, content);
  addLedger(next, "market.sell", sellPrice(unit, content));
  chronicle(next, "unitSold", { units: [unit] });
  syncChronicle(next);
  return ok(next);
}

// ── 망명 장군(T54) ──────────────────────────────────────────────

/** 망명 장군 값: 장군 능력 × exile.priceMult × 위협도 보정. TODO(Q-033): 기획서에 장군 가격이 없다. */
export function exilePrice(state: GameState, listing: ExileListing, content: Content): number {
  const m = content.campaign.market;
  return (
    generalAbility(listing.general, content) *
    m.exile.priceMult *
    (1 + state.lord.threat / m.threatDiv)
  );
}

/** 망명 장군을 들인다. 충성 40, 명부에 들어오고 부대에는 붙지 않는다. 큰 결정을 쓰지 않는다. */
export function buyExile(state: GameState, listingId: string, content: Content): Result<GameState> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const cap = marketAbilityCap(state, content);
  if (cap === undefined) return fail("rankNoMarket");
  const listing = state.market.exiles.find((l) => l.id === listingId);
  if (listing === undefined) return fail("unknownListing");
  if (generalAbility(listing.general, content) > cap) return fail("marketAbilityCap");
  const price = exilePrice(state, listing, content);
  if (state.tribute < price) return fail("notEnoughTribute");
  const next = structuredClone(state);
  const general = structuredClone(listing.general);
  let serial = next.player.generals.length + 1;
  while (next.player.generals.some((g) => g.id === `p-g${serial}`)) serial += 1;
  general.id = `p-g${serial}`;
  next.player.generals.push(general);
  next.market.exiles = next.market.exiles.filter((l) => l.id !== listingId);
  addLedger(next, "market.exile", -price);
  assignPortraits(next, content);
  return ok(next);
}

/**
 * 왕국의 빈 장군 자리를 망명 장군으로 채운다(기획서 10.2절 3번, 연 1회). state를 직접 바꾼다.
 * 빈 자리 = 그 규모 장군 수 구간의 위 끝 − 은퇴하지 않은 장군 수(TODO(Q-033)). 자리가 있으면 kingdomChance로 한 명.
 * 능력은 그 규모의 부대 능력 구간(kingdomGen과 같다), 장군이 없는 부대 중 연대가 가장 높은 부대에 붙는다.
 * 왕자로 채우는 쪽은 7단계.
 */
export function yearlyKingdomExiles(state: GameState, content: Content, rng: Rng): NewsItem[] {
  const news: NewsItem[] = [];
  const m = content.campaign.market;
  const book = nameBookOf(state);
  for (const id of Object.keys(state.kingdoms).sort()) {
    if (isRuined(state, id)) continue;
    const k = state.kingdoms[id]!;
    const def = content.kingdoms.find((d) => d.id === id);
    if (def === undefined) continue;
    const size = content.campaign.kingdomSizes[def.size];
    const r = rng.fork(`kingdom:${id}`);
    const active = k.generals.filter((g) => !g.retired).length;
    if (active >= size.generals[1] || !r.chance(m.exile.kingdomChance)) continue;
    let serial = k.generals.length + 1;
    while (k.generals.some((g) => g.id === `${id}-g${serial}`)) serial += 1;
    const culture = pick(r, def.cultures);
    const gender = r.int(0, 1) === 0 ? "m" : "f";
    const general = exileGeneral(
      `${id}-g${serial}`,
      personName(content, book, r, culture, gender),
      r.int(size.ability[0], size.ability[1]),
      pick(r, ROWS),
      content,
    );
    k.generals.push(general);
    const host = k.units
      .filter((u) => u.generalId === undefined)
      .sort((a, b) => b.cohesion - a.cohesion)[0];
    if (host !== undefined) host.generalId = general.id;
    const now = state.clock;
    news.push({
      id: `news-${now.year}-${now.season}-exile-${general.id}`,
      when: { ...now },
      kind: "person",
      textKey: "news.person.exileJoined",
      params: { kingdom: id, name: general.name },
      confirmed: true,
      wrong: false,
    });
  }
  return news;
}

// ── 용병 계약(T54) ──────────────────────────────────────────────

/** 용병 계약금(계절마다): 고용 때 부대 가치 × mercenary.feeMult. */
export function mercenaryFee(listing: MarketListing, content: Content): number {
  return unitValue(listing.unit, content) * content.campaign.market.mercenary.feeMult;
}

/**
 * 용병을 고용한다. 연대는 그대로, 장군은 따라오지 않는다. 병영 정원에 센다.
 * 고용 때는 돈을 내지 않고 계절 끝마다 계약금을 낸다. 큰 결정을 쓰지 않는다.
 */
export function hireMercenary(
  state: GameState,
  listingId: string,
  content: Content,
): Result<GameState> {
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const cap = marketAbilityCap(state, content);
  if (cap === undefined) return fail("rankNoMarket");
  const listing = state.market.listings.find((l) => l.id === listingId);
  if (listing === undefined) return fail("unknownListing");
  if (listing.contract === undefined) return fail("notMercenary");
  if (unitAbility(listing.unit, content) > cap) return fail("marketAbilityCap");
  if (state.player.units.length >= barracksCapacity(state, content)) return fail("barracksFull");
  const next = structuredClone(state);
  const unit = structuredClone(listing.unit);
  unit.id = nextUnitId(next.player.units);
  unit.drill = null;
  delete unit.generalId;
  unit.mercenary = {
    fee: mercenaryFee(listing, content),
    seasons: listing.contract.seasons,
    seasonsLeft: listing.contract.seasons,
    kingdomId: listing.kingdomId,
  };
  next.player.units.push(unit);
  joinReserves(next, unit.id, content);
  takeListing(next, listingId);
  return ok(next);
}

/** 마지막 계절(남은 1)의 용병 계약을 같은 값, 같은 기간으로 연장한다. 큰 결정을 쓰지 않는다. */
export function extendMercenary(state: GameState, unitId: string): Result<GameState> {
  const unit = state.player.units.find((u) => u.id === unitId);
  if (unit === undefined) return fail("unknownUnit");
  if (unit.mercenary === undefined) return fail("notMercenary");
  if (unit.mercenary.seasonsLeft !== 1) return fail("contractNotEnding");
  const next = structuredClone(state);
  const c = next.player.units.find((u) => u.id === unitId)!.mercenary!;
  c.seasonsLeft += c.seasons;
  return ok(next);
}

/**
 * 용병 부대를 내보낸다. state를 직접 바꾼다. 붙은 장군은 명부에 남는다.
 * 본거지 편성은 refillFormation으로, 원정 편성의 빈칸은 그 원정의 예비대로 채운다(다음 전투 전에 빠진다).
 */
export function dismissUnits(state: GameState, ids: ReadonlySet<string>, content: Content): void {
  if (ids.size === 0) return;
  state.player.units = state.player.units.filter((u) => !ids.has(u.id));
  const f = state.player.formation;
  for (const [cell, id] of Object.entries(f.cells)) {
    if (ids.has(id)) delete f.cells[cell as keyof typeof f.cells];
  }
  f.reserves = f.reserves.filter((id) => !ids.has(id));
  for (const t of Object.values(state.territories))
    t.garrison = t.garrison.filter((id) => !ids.has(id));
  for (const exp of state.expeditions) {
    exp.units = exp.units.filter((id) => !ids.has(id));
    exp.reserves = exp.reserves.filter((id) => !ids.has(id));
    const ef = exp.formation;
    ef.reserves = ef.reserves.filter((id) => !ids.has(id));
    for (const [cell, id] of Object.entries(ef.cells)) {
      if (!ids.has(id)) continue;
      const sub = ef.reserves.shift();
      if (sub === undefined) {
        delete ef.cells[cell as keyof typeof ef.cells];
        continue;
      }
      ef.cells[cell as keyof typeof ef.cells] = sub;
      exp.reserves = exp.reserves.filter((r) => r !== sub);
      exp.units.push(sub);
    }
    if (exp.siege !== undefined) {
      exp.siege.playerOut = exp.siege.playerOut.filter((id) => !ids.has(id));
    }
  }
  for (const id of ids) delete state.awayWeeks[id];
  refillFormation(state, content);
}

/**
 * 계절 끝 용병 계약(공물 정산 뒤). state를 직접 바꾼다.
 * 파산(공물 < 0)이면 모든 용병이 이탈한다(기획서 20장). 아니면 남은 계절이 1 줄고 0이면 돌아간다.
 * 소식은 다음 계절 시각으로 만든다.
 */
export function settleMercenaries(state: GameState, content: Content, arrives: Clock): NewsItem[] {
  const mercs = state.player.units.filter((u) => u.mercenary !== undefined);
  if (mercs.length === 0) return [];
  const bankrupt = state.tribute < 0;
  const leaving = new Set<string>();
  const news: NewsItem[] = [];
  for (const u of mercs) {
    const c = u.mercenary!;
    if (!bankrupt) c.seasonsLeft -= 1;
    if (!bankrupt && c.seasonsLeft > 0) continue;
    leaving.add(u.id);
    const key = bankrupt ? "mercenaryFled" : "mercenaryDone";
    news.push({
      id: `news-${arrives.year}-${arrives.season}-${key}-${u.id}`,
      when: { ...arrives },
      kind: "transfer",
      textKey: `news.transfer.${key}`,
      params: { name: u.name, kingdom: c.kingdomId },
      confirmed: true,
      wrong: false,
    });
  }
  for (const u of mercs) if (leaving.has(u.id)) chronicle(state, "unitLeft", { units: [u] });
  dismissUnits(state, leaving, content);
  syncChronicle(state);
  return news;
}

/** 이번 계절 끝에 낼 용병 계약금 합. */
export function mercenaryUpkeep(state: GameState): number {
  return state.player.units.reduce((a, u) => a + (u.mercenary?.fee ?? 0), 0);
}
