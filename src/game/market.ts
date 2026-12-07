import type { Content, CultureId } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { awayOnExpedition } from "./expeditionRoster";
import { barracksCapacity, nextUnitId } from "./facilities";
import { cultureWeights } from "./kingdomGen";
import { rankAtLeast } from "./levels";
import { unitName } from "./names";
import { fail, ok, type Result } from "./result";
import { nameBookOf } from "./royals";
import { isRuined } from "./territory";
import type { GameState, LedgerKind, MarketListing, TacticId, UnitState } from "./types";
import { statsFromAbility, unitAbility } from "./units";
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

/** 문화의 전술 성향: 문화 가중치가 가장 큰 전술(같으면 TACTIC 순서가 앞선 것). */
function cultureTactic(culture: CultureId, content: Content): TacticId {
  const w = cultureWeights([culture], content);
  let best: TacticId = "bulwark";
  for (const t of ["bulwark", "wedge", "wings"] as const) if (w[t] > w[best]) best = t;
  return best;
}

/**
 * 그 문화의 전술 성향이 가장 많이 쓰는 병종(칸 수가 가장 많은 병종, 같으면 모두).
 * TODO(Q-032): 「전술 성향에 맞는 병종」을 이렇게 읽었다. 방벽 사제대, 쐐기 궁대, 날개 경기병.
 */
export function demandedTroops(culture: CultureId, content: Content): TroopId[] {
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

/** 병사만 흩어 사는 값: 시장 가격 × soldierPriceMult. */
export function soldierPrice(state: GameState, listing: MarketListing, content: Content): number {
  return listingPrice(state, listing, content).price * content.campaign.market.soldierPriceMult;
}

/** 자기 부대를 팔아 받는 값: 가치 × sellMult. */
export function sellPrice(unit: UnitState, content: Content): number {
  return unitValue(unit, content) * content.campaign.market.sellMult;
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

/** 생성 매물 하나. 출처는 멸망하지 않은 왕국, 병종은 그 문화의 전술 성향 칸에서 뽑는다. */
function generatedListing(
  state: GameState,
  id: string,
  cap: number,
  rng: Rng,
  book: ReturnType<typeof nameBookOf>,
  content: Content,
): MarketListing | undefined {
  const m = content.campaign.market;
  const sources = content.kingdoms.filter((k) => !isRuined(state, k.id));
  if (sources.length === 0) return undefined;
  const def = pick(rng, sources);
  const culture = pick(rng, def.cultures);
  const troop = pick(rng, content.tactics[cultureTactic(culture, content)]).troop as TroopId;
  const hi = Math.min(m.generated.ability[1], cap);
  const lo = Math.min(m.generated.ability[0], hi);
  const ability = rng.int(lo, hi);
  return {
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
}

/**
 * 이번 계절 매물을 다시 뽑는다. state를 직접 바꾼다. 계절이 바뀐 직후(endSeason)와 새 게임·마이그레이션에서 부른다.
 * 참가 전 등급이면 매물이 없다(해산 부대는 남아 기다린다).
 */
export function rollMarket(state: GameState, content: Content): void {
  const cap = marketAbilityCap(state, content);
  if (cap === undefined) {
    state.market.listings = [];
    return;
  }
  const c = state.clock;
  const rng = createRng(state.rngState).fork(`market:${c.year}.${c.season}`);
  const m = content.campaign.market;
  const count = rng.int(m.listings[0], m.listings[1]);
  const listings: MarketListing[] = [];
  // 해산 부대가 먼저 나온다. 나온 순서는 rng로 섞는다.
  const pool = [...state.market.disbanded];
  while (listings.length < count && pool.length > 0) {
    const [taken] = pool.splice(rng.int(0, pool.length - 1), 1);
    listings.push(taken!);
  }
  state.market.disbanded = pool;
  const book = nameBookOf(state);
  for (let i = listings.length; i < count; i += 1) {
    const l = generatedListing(state, `m-${c.year}-${c.season}-${i + 1}`, cap, rng, book, content);
    if (l === undefined) break;
    listings.push(l);
  }
  state.market.listings = listings;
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
  if (state.rebellions.length > 0) return fail("rebellionPending");
  const cap = marketAbilityCap(state, content);
  if (cap === undefined) return fail("rankNoMarket");
  const listing = state.market.listings.find((l) => l.id === listingId);
  if (listing === undefined) return fail("unknownListing");
  if (unitAbility(listing.unit, content) > cap) return fail("marketAbilityCap");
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
  next.player.units.push(unit);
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
  next.player.units.push(unit);
  takeListing(next, listingId);
  addLedger(next, "market.buy", -price);
  return ok(next);
}

/**
 * 자기 부대를 판다: 가치 × sellMult를 받는다. 원정에 나간 부대(unitAway)와 주둔 부대(garrisoned)는 거부.
 * 붙어 있던 장군은 명부에 남는다. 출전 편성에서 빠진 칸은 남은 부대로 채운다.
 */
export function sellUnit(state: GameState, unitId: string, content: Content): Result<GameState> {
  if (state.rebellions.length > 0) return fail("rebellionPending");
  if (!marketOpen(state, content)) return fail("rankNoMarket");
  const unit = state.player.units.find((u) => u.id === unitId);
  if (unit === undefined) return fail("unknownUnit");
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
  return ok(next);
}
