import type { Content } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { perkReady, consumePerk } from "./council";
import { familyAuras, manorLevel, manorMax, tutorCount } from "./family";
import { joinReserves } from "./formation";
import { barracksCap, rankAtLeast } from "./levels";
import { createNameBook, unitName } from "./names";
import { fail, ok, type Result } from "./result";
import type { Clock, ConstructionKind, GameState, Season, UnitState } from "./types";
import { statsFromAbility } from "./units";

/**
 * 시설 건설과 부대 창설(3단계 T30). 저택과 가정교사 시설(4단계 T45)도 같은 규칙으로 짓는다. 기획서 9장, 20.1절, 데이터 명세 9.3 facilities.
 * - 건설은 큰 결정(season.ts applyDecision의 build)이다. 공물은 시작할 때 낸다. 완공은 buildSeasons 뒤 계절 시작.
 * - 창설은 병영 화면의 행동이다. 큰 결정을 쓰지 않는다.
 */

/** 병영 화면의 시설. 칸 이름이 player.facilities의 키와 같다. */
export const CONSTRUCTION_KINDS = [
  "training",
  "barracks",
  "wall",
] as const satisfies readonly ConstructionKind[];
/** 가문 시설(T45). 가문 화면(T46)이 쓴다. */
export const FAMILY_CONSTRUCTION_KINDS: readonly ConstructionKind[] = ["manor", "tutor"];

export function clockIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

/** 그때에서 n계절 뒤의 첫 주. */
export function addSeasons(c: Clock, n: number): Clock {
  const i = clockIndex(c) + n;
  return { year: Math.floor(i / 4), season: (i % 4) as Season, week: 0 };
}

/** 훈련 방침을 받을 수 있는 부대 수. */
export function drillLimit(state: GameState, content: Content): number {
  return state.player.facilities.training * content.campaign.growth.unitsPerFacility;
}

function barracksLevelCount(content: Content): number {
  return content.campaign.facilities.barracksCapacity.length;
}

/** 병영 등급의 상한: 악마 등급이 정한 값과 표의 끝 중 작은 것. */
export function barracksMax(state: GameState, content: Content): number {
  return Math.min(barracksCap(state, content), barracksLevelCount(content));
}

/** 표에서 병영 등급(1부터)의 칸. 표 밖이면 끝 칸. */
function byBarracksLevel(list: readonly number[], level: number): number {
  return list[Math.min(list.length, Math.max(1, level)) - 1]!;
}

/** 부대 보유 상한(정원). 기획서 20.1절. */
export function barracksCapacity(state: GameState, content: Content): number {
  return byBarracksLevel(
    content.campaign.facilities.barracksCapacity,
    state.player.facilities.barracks,
  );
}

/** 창설 능력. 기획서 9장. */
export function foundAbility(state: GameState, content: Content): number {
  // 장인 오라(4단계 T41)를 더한다.
  return (
    byBarracksLevel(content.campaign.facilities.foundAbility, state.player.facilities.barracks) +
    familyAuras(state, content).craft
  );
}

/** 창설 비용: foundBase + 병영 등급 × foundPerBarracks. */
export function foundCost(state: GameState, content: Content): number {
  const e = content.campaign.economy;
  return e.foundBase + state.player.facilities.barracks * e.foundPerBarracks;
}

/**
 * 시설 하나의 건설 비용. 병영은 올라갈 등급 × barracksCostPerLevel이다(Q-017 임시 처리).
 */
export function buildCost(state: GameState, kind: ConstructionKind, content: Content): number {
  const base = baseBuildCost(state, kind, content);
  // 평의회 특전 시설 설계도(T58): 다음 건설 한 번 −blueprintDiscount(내림).
  if (!perkReady(state, "blueprint")) return base;
  return Math.floor(base * (1 - content.campaign.council.blueprintDiscount));
}

function baseBuildCost(state: GameState, kind: ConstructionKind, content: Content): number {
  const f = content.campaign.facilities;
  switch (kind) {
    case "training":
      return f.trainingCost;
    case "barracks":
      return (state.player.facilities.barracks + 1) * f.barracksCostPerLevel;
    case "wall":
      return f.wallCost;
    // 가문 시설(4단계 T45).
    case "manor":
      return (manorLevel(state) + 1) * content.campaign.manor.expandCostPerLevel;
    case "tutor":
      return content.campaign.manor.tutorCost;
    // 공방(T128).
    case "workshop":
      return content.campaign.workshop.cost;
  }
}

/** 상한 도달 거부 코드. 상한이 아니면 undefined. */
function maxError(state: GameState, kind: ConstructionKind, content: Content): string | undefined {
  const f = content.campaign.facilities;
  const p = state.player.facilities;
  switch (kind) {
    case "training":
      return p.training >= f.trainingMax ? "facilityMax" : undefined;
    case "barracks":
      if (p.barracks >= barracksLevelCount(content)) return "facilityMax";
      return p.barracks >= barracksCap(state, content) ? "barracksRank" : undefined;
    case "wall":
      return p.wall + f.wallStep > f.wallMax ? "facilityMax" : undefined;
    case "manor":
      return manorLevel(state) >= manorMax(content) ? "facilityMax" : undefined;
    case "tutor":
      return tutorCount(state) >= content.campaign.manor.tutorMax ? "facilityMax" : undefined;
    case "workshop":
      if (state.player.workshop !== undefined) return "facilityMax";
      return rankAtLeast(state.lord.rank, content.campaign.workshop.rank, content)
        ? undefined
        : "workshopRank";
  }
}

/** 지금 그 시설을 지을 수 없는 까닭. 지을 수 있으면 undefined. 큰 결정 수는 보지 않는다. */
export function buildError(
  state: GameState,
  kind: ConstructionKind,
  content: Content,
): string | undefined {
  if (state.construction !== null) return "constructionBusy";
  const max = maxError(state, kind, content);
  if (max !== undefined) return max;
  if (state.tribute < buildCost(state, kind, content)) return "notEnoughTribute";
  return undefined;
}

/**
 * 공사를 시작한다. state를 직접 바꾼다(applyDecision이 복사본을 넘긴다). 거부면 코드를 돌려준다.
 */
export function startConstruction(
  state: GameState,
  kind: ConstructionKind,
  content: Content,
): string | undefined {
  const error = buildError(state, kind, content);
  if (error !== undefined) return error;
  const cost = buildCost(state, kind, content);
  state.tribute -= cost;
  state.log.push({ when: { ...state.clock }, kind: "build.facility", amount: -cost });
  if (perkReady(state, "blueprint")) consumePerk(state, "blueprint");
  state.construction = {
    kind,
    doneAt: addSeasons(state.clock, content.campaign.facilities.buildSeasons),
  };
  return undefined;
}

/** 완공 시점이 되었으면 시설을 올리고 공사를 비운다. state를 직접 바꾼다. 계절이 바뀐 직후에 부른다. */
export function completeConstruction(state: GameState, content: Content): void {
  const c = state.construction;
  if (c === null || clockIndex(state.clock) < clockIndex(c.doneAt)) return;
  const p = state.player.facilities;
  switch (c.kind) {
    case "training":
      p.training += 1;
      break;
    case "barracks":
      p.barracks += 1;
      break;
    case "wall":
      p.wall += content.campaign.facilities.wallStep;
      break;
    case "manor":
      p.manor = manorLevel(state) + 1;
      break;
    case "tutor":
      p.tutors = tutorCount(state) + 1;
      break;
    case "workshop":
      state.player.workshop = { gear: {} };
      break;
  }
  state.construction = null;
}

/** 다음 플레이어 부대 id(p-uN). 시장에서 산 부대도 쓴다(T53). */
export function nextUnitId(units: readonly UnitState[]): string {
  let n = 0;
  for (const u of units) {
    const m = /^p-u(\d+)$/.exec(u.id);
    if (m !== null) n = Math.max(n, Number(m[1]));
  }
  return `p-u${n + 1}`;
}

/**
 * 병영에서 부대를 창설한다(기획서 9장). 비용 foundCost, 연대 foundCohesion,
 * 능력은 병영 등급의 창설 능력을 병종 주 능력에 넣고 나머지는 × offStatMult.
 * 정원(barracksCapacity)을 넘으면 거부한다. 이름은 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
 */
export function foundUnit(state: GameState, troop: TroopId, content: Content): Result<GameState> {
  if (!content.troops.some((t) => t.id === troop)) return fail("unknownTroop");
  if (state.player.units.length >= barracksCapacity(state, content)) return fail("barracksFull");
  const cost = foundCost(state, content);
  if (state.tribute < cost) return fail("notEnoughTribute");

  const next = structuredClone(state);
  const id = nextUnitId(next.player.units);
  const book = createNameBook();
  for (const u of next.player.units) book.used.add(u.name);
  const rng = createRng(next.rngState).fork(`found:${id}`);
  const ability = foundAbility(next, content);
  next.player.units.push({
    id,
    name: unitName(content, book, rng, "legion", troop),
    troop,
    stats: statsFromAbility(troop, ability, content),
    foundStat: ability,
    cohesion: content.campaign.facilities.foundCohesion,
    aptitudeBonus: {},
    drill: null,
    since: next.clock.year,
  });
  joinReserves(next, id, content);
  next.tribute -= cost;
  next.log.push({ when: { ...next.clock }, kind: "found.unit", amount: -cost });
  return ok(next);
}
