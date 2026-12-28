import type { Content, TraditionId } from "@content/schema";
import type { ArmyInput, BattleResult, Side, UnitInput } from "@engine/battle/types";
import { chronicle, chronicleUnitNo } from "./chronicle";
import type { Clock, GameState, UnitState, UnitTradition } from "./types";

/**
 * 부대 전통(T124, 기획서 7.3절). 기록은 부대(`UnitState.traditions`)와 연대기에 남고, 힘은 연대가 깨운다(Q-067).
 *
 * - 「첫 피」는 연대기의 첫 승리 기록이 곧 전통이라 부대에 따로 적지 않는다.
 * - 왕국의 부대와 용병에게는 전통이 없다.
 * - 엔진은 전통의 이름을 모른다. withTraditions가 이번 적에게 듣는 값만 부대 입력에 싣는다.
 */

/** 연대와 상관없이 늘 듣고 자리도 쓰지 않는 전통. 나머지는 연대가 깨운 수만큼만 듣는다. */
const ALWAYS: ReadonlySet<TraditionId> = new Set<TraditionId>(["threeGuards", "oldFlag", "grudge"]);

/** 이번 전투의 적. 연합군은 여러 나라가 섞여 한 왕국으로 치지 않는다(Q-074). */
export interface Foe {
  /** 왕국 하나와 싸울 때만. */
  kingdomId?: string;
  /** 왕국의 성을 치는 공성. 우리 땅을 지키는 전투는 아니다(Q-074). */
  siege?: boolean;
  heroes?: boolean;
}

export function hasTradition(unit: UnitState, id: TraditionId, kingdomId?: string): boolean {
  return (unit.traditions ?? []).some((t) => t.id === id && t.kingdomId === kingdomId);
}

/** 지금 듣는 전통. 자리를 쓰는 것은 나중에 얻은 것부터 연대가 깨운 수만큼이다. 얻은 차례로 돌려준다. */
export function awakeTraditions(unit: UnitState, content: Content): UnitTradition[] {
  const all = unit.traditions ?? [];
  const slots = content.campaign.traditions.wake.filter((c) => unit.cohesion >= c).length;
  const ranked = all.filter((t) => !ALWAYS.has(t.id));
  const awake = new Set(ranked.slice(Math.max(0, ranked.length - slots)));
  return all.filter((t) => ALWAYS.has(t.id) || awake.has(t));
}

/** 화면에 보일 전통의 상태(T125), 얻은 차례. 잠든 것에는 깨어나는 연대가 붙고, 자리에서 밀려났으면 없다. */
export function traditionStates(
  unit: UnitState,
  content: Content,
): { tradition: UnitTradition; awake: boolean; wakesAt?: number }[] {
  const all = unit.traditions ?? [];
  const { wake } = content.campaign.traditions;
  const awake = new Set(awakeTraditions(unit, content));
  const latest = all.filter((t) => !ALWAYS.has(t.id)).reverse();
  return all.map((tradition) => {
    if (awake.has(tradition)) return { tradition, awake: true };
    const wakesAt = wake[latest.indexOf(tradition)];
    return { tradition, awake: false, ...(wakesAt === undefined ? {} : { wakesAt }) };
  });
}

/** 이번 적에게 듣는 전투의 값. 듣는 것이 없으면 빈 객체다. */
export interface TraditionEffects {
  /** 시작 사기 보정. */
  morale?: number;
  breakMorale?: number;
  damageMult?: number;
}

/** 전통 하나의 값: 사기, 이탈하는 사기, 피해의 비율, 배속할 때의 연대, 연대의 바닥. 화면의 글도 이 수를 쓴다. */
export function traditionValue(id: TraditionId, content: Content): number {
  const k = content.campaign.traditions;
  switch (id) {
    case "firstBlood":
      return 0;
    case "underWalls":
      return k.underWalls.morale;
    case "unbroken":
      return k.unbroken.breakMorale;
    case "heroHunter":
      return k.heroHunter.damage;
    case "threeGuards":
      return k.threeGuards.assignGeneralCoh;
    case "oldFlag":
      return k.oldFlag.floor;
    case "grudge":
      return k.grudge.morale;
    case "vengeance":
      return k.vengeance.damage;
  }
}

/** 깨어난 전통 가운데 이번 적과의 전투에 듣는 것. 배치 화면의 부대 카드도 이것을 보인다. */
export function heardTraditions(unit: UnitState, foe: Foe, content: Content): UnitTradition[] {
  return awakeTraditions(unit, content).filter((t) => {
    const here = t.kingdomId !== undefined && t.kingdomId === foe.kingdomId;
    if (t.id === "underWalls") return foe.siege === true;
    if (t.id === "heroHunter") return foe.heroes === true;
    if (t.id === "grudge" || t.id === "vengeance") return here;
    return t.id === "unbroken";
  });
}

export function traditionEffects(unit: UnitState, foe: Foe, content: Content): TraditionEffects {
  let morale = 0;
  let damage = 0;
  let breakMorale: number | undefined;
  for (const { id } of heardTraditions(unit, foe, content)) {
    const value = traditionValue(id, content);
    if (id === "unbroken") breakMorale = value;
    else if (id === "underWalls" || id === "grudge") morale += value;
    else damage += value;
  }
  return {
    ...(morale === 0 ? {} : { morale }),
    ...(breakMorale === undefined ? {} : { breakMorale }),
    ...(damage === 0 ? {} : { damageMult: 1 + damage }),
  };
}

/** 플레이어 군대(출전과 예비대)에 이번 적에게 듣는 전통을 싣는다. 등급 오라의 사기에 더한다. */
export function withTraditions(
  army: ArmyInput,
  state: GameState,
  foe: Foe,
  content: Content,
): ArmyInput {
  const byId = new Map(state.player.units.map((u) => [u.id, u]));
  const apply = (input: UnitInput): UnitInput => {
    const unit = byId.get(input.id);
    if (unit?.traditions === undefined) return input;
    const { morale, ...rest } = traditionEffects(unit, foe, content);
    return {
      ...input,
      ...rest,
      ...(morale === undefined ? {} : { rankBonus: (input.rankBonus ?? 0) + morale }),
    };
  };
  return {
    ...army,
    units: army.units.map(apply),
    ...(army.reserves === undefined ? {} : { reserves: army.reserves.map(apply) }),
  };
}

// ── 연대를 지키는 전통 ──────────────────────────────────────

/** 연대가 내려갈 수 있는 바닥. 「오래된 깃발」이 있으면 30이다. */
function cohesionFloor(unit: UnitState, content: Content): number {
  return hasTradition(unit, "oldFlag") ? content.campaign.traditions.oldFlag.floor : 0;
}

/** delta만큼 바꾼 연대. 바닥 아래로는 내려가지 않는다. 위쪽 상한은 부르는 쪽이 본다. */
export function shiftedCohesion(unit: UnitState, delta: number, content: Content): number {
  return Math.max(cohesionFloor(unit, content), unit.cohesion + delta);
}

/** 새 장군을 붙일 때 바뀌는 연대. 「3대 근위대」면 덜 떨어진다. */
export function assignCohesion(unit: UnitState, content: Content): number {
  return hasTradition(unit, "threeGuards")
    ? content.campaign.traditions.threeGuards.assignGeneralCoh
    : content.campaign.roster.assignGeneralCoh;
}

/** 새 장군을 붙인 뒤의 연대와, 그래서 잠들 전통(T125). */
export function sleepingAfterAssign(
  unit: UnitState,
  content: Content,
): { cohesion: number; sleeping: UnitTradition[] } {
  const cohesion = shiftedCohesion(unit, assignCohesion(unit, content), content);
  const left = new Set(awakeTraditions({ ...unit, cohesion }, content));
  return { cohesion, sleeping: awakeTraditions(unit, content).filter((t) => !left.has(t)) };
}

// ── 판정 ────────────────────────────────────────────────────

/** 부대마다 전통을 하나씩 준다. 이미 있으면 건너뛴다. 새로 얻은 부대는 연대기의 한 줄에 함께 적는다. */
function grant(
  state: GameState,
  units: readonly UnitState[],
  id: UnitTradition["id"],
  at: { place?: string; kingdomId?: string },
  content: Content,
): void {
  const { place, kingdomId } = at;
  const fresh = units.filter((u) => u.mercenary === undefined && !hasTradition(u, id, kingdomId));
  if (fresh.length === 0) return;
  for (const u of fresh) {
    (u.traditions ??= []).push({
      id,
      at: { ...state.clock },
      ...(place === undefined ? {} : { place }),
      ...(kingdomId === undefined ? {} : { kingdomId }),
    });
    u.cohesion = shiftedCohesion(u, 0, content);
  }
  chronicle(state, "tradition", {
    tradition: id,
    units: fresh,
    ...(place === undefined ? {} : { place }),
  });
}

function sameClock(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season && a.week === b.week;
}

/**
 * 전투 뒤의 전통. 연대와 장군의 뒤처리 다음에 부른다. state를 직접 바꾼다.
 * 전장에 선 부대만 본다. 끝까지 쓰이지 않은 예비대는 들지 않고, 교체로 들어온 부대는 든다.
 */
export function earnTraditions(
  state: GameState,
  result: BattleResult,
  at: Foe & { side: Side; place: string },
  content: Content,
): void {
  const { place, kingdomId } = at;
  const pick = (ids: readonly string[]) => {
    const set = new Set(ids);
    return state.player.units.filter((u) => set.has(u.id) && u.mercenary === undefined);
  };
  const fielded = pick(result.fielded[at.side]);
  if (result.winner === at.side) {
    if (at.siege === true) grant(state, fielded, "underWalls", { place }, content);
    if (at.heroes === true) grant(state, fielded, "heroHunter", { place }, content);
    if (kingdomId !== undefined) {
      const sworn = fielded.filter((u) => hasTradition(u, "grudge", kingdomId));
      for (const u of sworn) {
        u.traditions = u.traditions!.filter((t) => t.id !== "grudge" || t.kingdomId !== kingdomId);
      }
      grant(state, sworn, "vengeance", { place, kingdomId }, content);
    }
  } else {
    grant(state, pick(result.stood[at.side]), "unbroken", { place }, content);
    if (kingdomId !== undefined) {
      const broken = pick(result.outUnits[at.side]).filter((u) => countRout(u, kingdomId, state));
      const { routs } = content.campaign.traditions.grudge;
      const sworn = broken.filter((u) => u.routs![kingdomId]!.length >= routs);
      for (const u of sworn) forgetRouts(u, kingdomId);
      grant(state, sworn, "grudge", { place, kingdomId }, content);
    }
  }
  grantStanding(state, content);
}

/** 그 왕국에 진 전투에서 이탈한 때를 적는다. 원한이나 설욕이 이미 있으면 세지 않는다. */
function countRout(unit: UnitState, kingdomId: string, state: GameState): boolean {
  if (hasTradition(unit, "grudge", kingdomId) || hasTradition(unit, "vengeance", kingdomId)) {
    return false;
  }
  const list = ((unit.routs ??= {})[kingdomId] ??= []);
  if (!list.some((c) => sameClock(c, state.clock))) list.push({ ...state.clock });
  return true;
}

function forgetRouts(unit: UnitState, kingdomId: string): void {
  delete unit.routs![kingdomId];
  if (Object.keys(unit.routs!).length === 0) delete unit.routs;
}

/** 전투의 승패와 상관없는 전통: 서로 다른 장군 셋, 창설 10년. 장군은 연대기의 재임으로 센다. */
function grantStanding(state: GameState, content: Content): void {
  const k = content.campaign.traditions;
  const c = state.chronicle;
  const led = state.player.units.filter((u) => {
    const no = chronicleUnitNo(c, u);
    if (no === undefined) return false;
    const generals = c.tenures.filter((x) => x.unit === no).map((x) => x.general);
    return new Set(generals).size >= k.threeGuards.generals;
  });
  grant(state, led, "threeGuards", {}, content);
  const old = state.player.units.filter(
    (u) => u.since !== undefined && state.clock.year - u.since >= k.oldFlag.years,
  );
  grant(state, old, "oldFlag", {}, content);
}

/**
 * 해마다 봄의 판정. 은퇴한 장군의 재임이 닫힌 뒤(syncChronicle)에 부른다. state를 직접 바꾼다.
 * 연대 70 이상인 부대의 장군이 은퇴하면 「오래된 깃발」이다. 은퇴의 갈래를 고르는 창은 없다.
 */
export function springTraditions(state: GameState, content: Content): void {
  const c = state.chronicle;
  const left = new Set(
    c.tenures
      .filter((x) => x.end === "retired" && x.to !== undefined && sameClock(x.to, state.clock))
      .map((x) => x.unit),
  );
  const honored = state.player.units.filter((u) => {
    const no = chronicleUnitNo(c, u);
    return (
      no !== undefined &&
      left.has(no) &&
      u.cohesion >= content.campaign.traditions.oldFlag.retireCohesion
    );
  });
  grant(state, honored, "oldFlag", {}, content);
  grantStanding(state, content);
}
