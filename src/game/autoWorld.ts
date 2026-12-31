import type { AnnualTaskId, Content } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import type { AutoHouse } from "./autoHouse";
import { swapSortie } from "./barracks";
import { ANNUAL_PICKS, chooseAnnual } from "./council";
import { awayOnExpedition } from "./expeditionRoster";
import { barracksCapacity, buildError, foundCost, foundUnit } from "./facilities";
import { seasonSettleTotal } from "./forecast";
import { activeGenerals } from "./generals";
import { canSiege, generalSlots, kingdomSizeOpen } from "./levels";
import {
  buyExile,
  buyUnit,
  exilePrice,
  hireMercenary,
  listingPrice,
  marketOpen,
  mercenaryFee,
  sellUnit,
} from "./market";
import type { Result } from "./result";
import { applyDecision } from "./season";
import { isAdjacent } from "./territory";
import type { GameState, MarketListing, UnitState } from "./types";
import { unitAbility } from "./units";
import { garrisonOf } from "./vassal";

/**
 * 월드 자동 방침(5단계 T60, 세월 넘기기와 측정 도구). 사람 플레이어가 시장·평의회를 쓰는 방식을 흉내 낸다.
 * 규칙을 바꾸지 않고, 게임 명령(buyUnit, foundUnit, chooseAnnual …)만 부른다. 거부되면 그대로 둔다.
 *
 * - growth: 남는 공물을 어디에 쓰는가.
 *   - default: 쓰지 않는다(4단계까지의 세월 넘기기와 같다).
 *   - barracks: 「병영 위주」. 가장 많은 병종으로 부대를 창설하고, 병영이 차면 병영을 올린다.
 *   - market: 「시장 위주」. 유효 능력이 가장 높은 매물을 사거나 용병을 고용한다. 병영이 차면 더 약한 내 부대를 판다.
 *   barracks·market은 계절마다 출전 칸을 유효 능력이 높은 부대로 맞바꾼다(swapSortie).
 * - council: follow면 봄에 해낼 만한 연간 과제를 고른다.
 *   ignore면 평의회를 보지 않는다.
 * - exiles: 장군이 장군 슬롯보다 적으면 망명 장군을 산다.
 * - troops: balanced면 시작 로스터의 병종 비율을 지켜 창설하고, 출전 칸은 같은 병종끼리만 맞바꾼다.
 *   없으면 가장 많은 병종만 창설한다(T60의 방침 그대로).
 * - garrison: 속국마다 주둔 부대 수(측정용). 없으면 자동 방침 기본.
 * - guard: strong이면 속국마다 주둔 전력 눈금이 왕국군을 넘는 가장 약한 부대 하나를 둔다(불만이 줄어든다).
 *   넘는 부대가 없으면 garrison만큼 채운다(T110 측정용).
 * - wall: 위협도가 연합군 문턱을 넘으면 본거지 성벽을 이 수치까지 쌓는다. 병영보다 먼저다(T119 측정용). 없으면 쌓지 않는다.
 * 공물은 예비금(RESERVE_MIN과 다음 정산 적자의 두 배 중 큰 값) 위만 쓴다.
 */

export type AutoGrowth = "default" | "barracks" | "market";
export type AutoCouncil = "ignore" | "follow";

export interface AutoWorldOptions {
  growth: AutoGrowth;
  council: AutoCouncil;
  exiles: boolean;
  /** 「속국 위주」의 속국마다 주둔 부대 수. 없으면 자동 방침 기본(2). */
  garrison?: number;
  /** strong이면 왕국군보다 센 부대 하나를 주둔시킨다. 없으면 약한 부대로 수만 채운다. */
  guard?: "strong";
  troops?: "balanced";
  /** 쌓아 둘 본거지 성벽 수치. 없으면 쌓지 않는다. */
  wall?: number;
  /** 왕자와 동맹의 방침(T150 측정, autoHouse.ts). 없으면 하지 않는다. */
  house?: AutoHouse;
  /** 새 왕자를 교섭하기 전에 남길 공물(T150). 없으면 살피지 않는다. */
  houseSpare?: number;
  /** 받을 수 있는 덤을 늘 받는다(T153 측정). 없으면 받지 않는다. */
  bonus?: true;
}

/** 4단계까지의 세월 넘기기와 같은 결과. */
export const NO_WORLD: AutoWorldOptions = { growth: "default", council: "ignore", exiles: false };

/** 방침의 정의(측정 도구의 사람 흉내). 게임 규칙 수치가 아니다. */
const RESERVE_MIN = 300;
/** 출전 부대 수(구조 상수). */
const SORTIE = 11;
/** 「연대 80 부대 둘」을 해낼 만하다고 보는 지금 연대. */
const VETERAN_NEAR = 70;
/** 「공물 1,500」을 해낼 만하다고 보는 지금 공물 비율. */
const TREASURY_NEAR = 0.6;
/** 「위협도 50 아래」를 해낼 만하다고 보는 지금 위협도 비율. */
const THREAT_NEAR = 0.6;

function orElse(r: Result<GameState>, fallback: GameState): GameState {
  return r.ok ? r.state : fallback;
}

/** 엔진과 같은 연대 반영(기획서 8장, balance.cohesion): 표시 능력 × (base + 연대 / divisor). */
export function effectiveAbility(
  unit: Pick<UnitState, "troop" | "stats" | "cohesion">,
  content: Content,
): number {
  const c = content.balance.cohesion;
  return unitAbility(unit, content) * (c.base + unit.cohesion / c.divisor);
}

/** 출전 칸에 세울 수 있는 부대(주둔·원정 아님) 중 유효 능력 상위 11개의 평균. */
export function sortiePower(state: GameState, content: Content): number {
  const top = freeUnits(state)
    .map((u) => effectiveAbility(u, content))
    .sort((a, b) => b - a)
    .slice(0, SORTIE);
  return top.length === 0 ? 0 : top.reduce((a, b) => a + b, 0) / top.length;
}

function freeUnits(state: GameState): UnitState[] {
  return state.player.units.filter(
    (u) => garrisonOf(state, u.id) === undefined && !awayOnExpedition(state, u.id),
  );
}

function reserve(state: GameState, content: Content): number {
  return Math.max(RESERVE_MIN, 2 * Math.max(0, -seasonSettleTotal(state, content)));
}

function spendable(state: GameState, cost: number, content: Content): boolean {
  return state.tribute - cost >= reserve(state, content);
}

function mostCommonTroop(state: GameState): TroopId {
  const counts = new Map<TroopId, number>();
  for (const u of state.player.units) counts.set(u.troop, (counts.get(u.troop) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
}

/** 시작 로스터의 비율에 견주어 가장 모자란 병종. */
function neededTroop(state: GameState, content: Content): TroopId {
  const counts = new Map<TroopId, number>();
  for (const u of state.player.units) counts.set(u.troop, (counts.get(u.troop) ?? 0) + 1);
  const roster = Object.entries(content.campaign.start.roster) as [TroopId, number][];
  return roster
    .filter(([, n]) => n > 0)
    .map(([t, n]) => [t, (counts.get(t) ?? 0) / n] as const)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]![0];
}

/** 팔 수 있는 내 부대 중 유효 능력이 가장 낮은 부대. */
function weakestSellable(state: GameState, content: Content): UnitState | undefined {
  return freeUnits(state)
    .filter((u) => u.mercenary === undefined)
    .sort(
      (a, b) =>
        effectiveAbility(a, content) - effectiveAbility(b, content) || a.id.localeCompare(b.id),
    )[0];
}

// ── 성장 ──────────────────────────────────────────────────────

function growBarracks(state: GameState, opts: AutoWorldOptions, content: Content): GameState {
  let next = state;
  const troop = mostCommonTroop(next);
  while (
    next.player.units.length < barracksCapacity(next, content) &&
    spendable(next, foundCost(next, content), content)
  ) {
    const r = foundUnit(
      next,
      opts.troops === "balanced" ? neededTroop(next, content) : troop,
      content,
    );
    if (!r.ok) break;
    next = r.state;
  }
  if (
    next.player.units.length >= barracksCapacity(next, content) &&
    buildError(next, "barracks", content) === undefined &&
    next.decisionsLeft > 0
  ) {
    next = orElse(applyDecision(next, { kind: "build", facility: "barracks" }, content), next);
  }
  return next;
}

/** 용사가 올 만큼 위협도가 오르기 전에 성벽을 쌓는다. */
function growWall(state: GameState, target: number, content: Content): GameState {
  if (state.player.facilities.wall >= target) return state;
  if (state.lord.threat < content.campaign.threat.coalition.at || state.decisionsLeft <= 0) {
    return state;
  }
  return orElse(applyDecision(state, { kind: "build", facility: "wall" }, content), state);
}

/** 매물을 산 뒤의 유효 능력(연대는 cohesionKeep만큼, 용병은 그대로). */
function boughtPower(state: GameState, l: MarketListing, content: Content): number {
  const keep = l.contract === undefined ? content.campaign.market.cohesionKeep : 1;
  return effectiveAbility({ ...l.unit, cohesion: Math.floor(l.unit.cohesion * keep) }, content);
}

function listingCost(state: GameState, l: MarketListing, content: Content): number {
  return l.contract === undefined
    ? listingPrice(state, l, content).price
    : mercenaryFee(l, content) * l.contract.seasons;
}

function growMarket(state: GameState, content: Content): GameState {
  if (!marketOpen(state, content)) return state;
  let next = state;
  const order = [...next.market.listings].sort(
    (a, b) =>
      boughtPower(next, b, content) - boughtPower(next, a, content) || a.id.localeCompare(b.id),
  );
  for (const l of order) {
    if (!next.market.listings.some((x) => x.id === l.id)) continue;
    if (!spendable(next, listingCost(next, l, content), content)) continue;
    if (next.player.units.length >= barracksCapacity(next, content)) {
      const weak = weakestSellable(next, content);
      if (weak === undefined || effectiveAbility(weak, content) >= boughtPower(next, l, content)) {
        continue;
      }
      next = orElse(sellUnit(next, weak.id, content), next);
    }
    next = orElse(
      l.contract === undefined ? buyUnit(next, l.id, content) : hireMercenary(next, l.id, content),
      next,
    );
  }
  return next;
}

/** 출전 칸의 가장 약한 부대를 편성 밖·예비대의 더 강한 부대와 맞바꾼다. */
function bestSortie(state: GameState, content: Content): GameState {
  let next = state;
  for (let guard = 0; guard < next.player.units.length; guard += 1) {
    const f = next.player.formation;
    const fielded = new Set(Object.values(f.cells));
    const free = freeUnits(next);
    const weakest = free
      .filter((u) => fielded.has(u.id))
      .sort((a, b) => effectiveAbility(a, content) - effectiveAbility(b, content))[0];
    const strongest = free
      .filter((u) => !fielded.has(u.id))
      .sort((a, b) => effectiveAbility(b, content) - effectiveAbility(a, content))[0];
    if (
      weakest === undefined ||
      strongest === undefined ||
      effectiveAbility(strongest, content) <= effectiveAbility(weakest, content)
    ) {
      break;
    }
    const r = swapSortie(next, strongest.id, weakest.id);
    if (!r.ok) break;
    next = r.state;
  }
  return next;
}

/** 병종마다, 출전 칸의 가장 약한 부대를 쉬는 같은 병종의 더 강한 부대와 맞바꾼다. */
function bestByTroop(state: GameState, content: Content): GameState {
  let next = state;
  for (const { id: troop } of content.troops) {
    for (let guard = 0; guard < next.player.units.length; guard += 1) {
      const fielded = new Set(Object.values(next.player.formation.cells));
      const list = freeUnits(next)
        .filter((u) => u.troop === troop)
        .sort((a, b) => effectiveAbility(a, content) - effectiveAbility(b, content));
      const weakest = list.find((u) => fielded.has(u.id));
      const strongest = [...list].reverse().find((u) => !fielded.has(u.id));
      if (
        weakest === undefined ||
        strongest === undefined ||
        effectiveAbility(strongest, content) <= effectiveAbility(weakest, content)
      ) {
        break;
      }
      const r = swapSortie(next, strongest.id, weakest.id);
      if (!r.ok) break;
      next = r.state;
    }
  }
  return next;
}

function hireExiles(state: GameState, content: Content): GameState {
  let next = state;
  if (!marketOpen(next, content)) return next;
  for (const x of [...next.market.exiles]) {
    if (activeGenerals(next.player.generals).length >= generalSlots(next, content)) break;
    if (!spendable(next, exilePrice(next, x, content), content)) continue;
    next = orElse(buyExile(next, x.id, content), next);
  }
  return next;
}

// ── 평의회 ────────────────────────────────────────────────────

/** 지금 상태로 보아 올해 해낼 만한 연간 과제인가(사람 플레이어의 어림). */
function feasible(id: AnnualTaskId, state: GameState, content: Content): boolean {
  const g = content.campaign.council.goals;
  switch (id) {
    case "treasury":
      return state.tribute >= g.treasury * TREASURY_NEAR;
    case "twoVeterans":
      return state.player.units.filter((u) => u.cohesion >= VETERAN_NEAR).length >= g.veterans;
    case "newTerritory":
      return canSiege(state, content);
    case "lowThreat":
      return state.lord.threat < g.lowThreat * THREAT_NEAR;
    case "fullSlots":
      return (
        state.player.units.filter((u) => u.generalId !== undefined).length >=
        generalSlots(state, content)
      );
    case "middleWin":
      return content.kingdoms.some(
        (k) =>
          k.size === "middle" &&
          state.territories[k.id] === undefined &&
          isAdjacent(state, k.id, content) &&
          kingdomSizeOpen(state, k.id, content),
      );
    case "marriage":
      return state.family.some(
        (m) => m.marriedAt === undefined && m.affinity >= content.campaign.marriage.minAffinity,
      );
    case "adultGeneral":
      return (state.children ?? []).some((c) => c.age + 1 >= content.campaign.education.adultAge);
    case "vassalSea":
      return (
        canSiege(state, content) &&
        content.kingdoms.some(
          (k) =>
            k.cultures.includes(g.seaCulture) &&
            state.territories[k.id] === undefined &&
            isAdjacent(state, k.id, content) &&
            kingdomSizeOpen(state, k.id, content),
        )
      );
  }
}

function chooseCouncil(state: GameState, content: Content): GameState {
  let next = state;
  if (next.clock.season !== 0) return next;
  for (const id of next.council.offer) {
    if (next.council.annual.length >= ANNUAL_PICKS) break;
    if (feasible(id, next, content)) next = orElse(chooseAnnual(next, id), next);
  }
  return next;
}

/**
 * 계절 첫머리, 원정을 내기 전의 월드 결정. 원정 중이 아닐 때 부른다.
 * 순서: 평의회(연간 과제 고르기) → 망명 장군 → 성장 → 출전 칸 맞바꾸기.
 */
export function worldDecide(state: GameState, opts: AutoWorldOptions, content: Content): GameState {
  let next = state;
  if (opts.council === "follow") next = chooseCouncil(next, content);
  if (opts.exiles) next = hireExiles(next, content);
  if (opts.wall !== undefined) next = growWall(next, opts.wall, content);
  if (opts.growth === "barracks") next = growBarracks(next, opts, content);
  if (opts.growth === "market") next = growMarket(next, content);
  if (opts.growth !== "default") {
    next = opts.troops === "balanced" ? bestByTroop(next, content) : bestSortie(next, content);
  }
  return next;
}
