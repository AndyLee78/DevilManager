import { chronicle } from "./chronicle";
import type { Content } from "@content/schema";
import type { FallenGeneral, Row, Side } from "@engine/battle/types";
import type { Rng } from "@engine/rng";
import { generalSlots } from "./levels";
import { createNameBook, demonName } from "./names";
import type { GameState, GeneralState, NewsItem, UnitState } from "./types";
import { generalFromAbility, unitAbility } from "./units";
import { shiftedCohesion } from "./traditions";
import { addNews } from "./news";

/**
 * 장군 노화, 은퇴, 적응, 사망, 각성(3단계 T29). 기획서 6.1, 6.2, 7.1절, 데이터 명세 9.3 aging·attach·awakening.
 * 모두 state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다). 무작위는 인자로 받은 rng에서만 나온다.
 */

/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;

function clampCohesion(v: number): number {
  return Math.min(COHESION_MAX, Math.max(0, v));
}

/** 은퇴하지 않은 장군. 봉급, 배속, 리포트는 이것만 본다. */
export function activeGenerals(generals: readonly GeneralState[]): GeneralState[] {
  return generals.filter((g) => !g.retired);
}

/** 장군을 붙인 부대에서 떼어 낸다. 연대는 바뀌지 않는다. */
function detach(units: UnitState[], generalId: string): void {
  for (const u of units) {
    if (u.generalId === generalId) delete u.generalId;
  }
}

/**
 * 한 해 노화(봄 계절 턴 시작). 나이 +1, 그 나이에 따라 신체 능력 하락(0 아래로는 내려가지 않음),
 * 그다음 은퇴 판정. 은퇴한 장군은 부대에서 떨어지고 명부에 retired로 남는다(3단계는 명예 은퇴만).
 */
export function ageGeneralList(
  generals: GeneralState[],
  units: UnitState[],
  content: Content,
  rng: Rng,
): void {
  const a = content.campaign.aging;
  for (const g of generals) {
    if (g.retired) continue;
    g.age += 1;
    const decline = g.age >= a.decline2From ? a.decline2 : g.age >= a.declineFrom ? a.decline1 : 0;
    if (decline > 0) {
      for (const s of a.physicalStats) g.stats[s] = Math.max(0, g.stats[s] - decline);
    }
    const retire =
      g.age >= a.forcedRetire || (g.age >= a.retireRollFrom && rng.chance(a.retireChance));
    if (retire) {
      g.retired = true;
      detach(units, g.id);
    }
  }
}

/** 플레이어와 모든 왕국의 장군을 한 해 늙힌다. 왕국마다 rng를 갈라 쓴다. */
export function ageAllGenerals(state: GameState, content: Content, rng: Rng): void {
  const serving = activeGenerals(state.player.generals);
  ageGeneralList(state.player.generals, state.player.units, content, rng.fork("player"));
  for (const g of serving) if (g.retired) chronicle(state, "retired", { people: [g] });
  for (const id of Object.keys(state.kingdoms).sort()) {
    const k = state.kingdoms[id]!;
    ageGeneralList(k.generals, k.units, content, rng.fork(`kingdom:${id}`));
  }
}

/** 새로 배속한 장군의 적응을 시작한다. */
export function startAdaptation(general: GeneralState, content: Content): void {
  general.adaptWeeksLeft = content.campaign.attach.adaptWeeks;
}

/**
 * 적응 주 수를 줄인다. 주 하나마다 1, 그 부대가 본거지에서 합동 훈련 중이면 jointDrillWeekCounts.
 * away: 그 주에 원정에 나가 있던 부대 id(훈련을 받지 않는다).
 */
export function tickAdaptation(
  state: GameState,
  weeks: number,
  away: ReadonlySet<string>,
  content: Content,
): void {
  if (weeks <= 0) return;
  for (const u of state.player.units) {
    if (u.generalId === undefined) continue;
    const g = state.player.generals.find((x) => x.id === u.generalId);
    if (g === undefined || g.adaptWeeksLeft <= 0) continue;
    const perWeek =
      u.drill === "joint" && !away.has(u.id) ? content.campaign.attach.jointDrillWeekCounts : 1;
    g.adaptWeeksLeft = Math.max(0, g.adaptWeeksLeft - perWeek * weeks);
  }
}

/**
 * 전투에서 쓰러진 장군 중 엔진이 사망으로 굴린 장군(diedRoll)을 지운다. 그 부대의 연대 −30(기획서 7장 표).
 * 플레이어는 진영 playerSide(야전 a, 공성 b), 왕국은 그 반대다. 던전 장군은 상태에 없으므로 건너뛴다.
 * 우리 장군의 전사는 소식에 남긴다(T183).
 */
export function applyGeneralDeaths(
  state: GameState,
  fallen: readonly FallenGeneral[],
  kingdomId: string | undefined,
  content: Content,
  playerSide: Side = "a",
): void {
  const coh = content.campaign.roster.generalDeathCoh;
  for (const f of fallen) {
    if (f.diedRoll !== true) continue;
    const side =
      f.side === playerSide
        ? state.player
        : kingdomId === undefined
          ? undefined
          : state.kingdoms[kingdomId];
    if (side === undefined) continue;
    const dead = side.generals.find((g) => g.id === f.generalId);
    if (dead === undefined) continue;
    for (const u of side.units) {
      if (u.generalId === f.generalId) {
        if (side === state.player) {
          const when = { ...state.clock };
          const item: NewsItem = {
            id: `general-died-${dead.id}`,
            when,
            kind: "person",
            textKey: "news.person.generalDied",
            params: { name: dead.name, unit: u.name },
            confirmed: true,
            wrong: false,
          };
          addNews(state, [item], when);
        }
        u.cohesion = clampCohesion(shiftedCohesion(u, coh, content));
        delete u.generalId;
      }
    }
    side.generals = side.generals.filter((g) => g.id !== f.generalId);
  }
}

/** 각성 한 번의 판정(전투 1회, 부대 하나). */
export function awakeningRoll(rng: Rng, content: Content, mult = 1): boolean {
  return rng.chance(Math.min(1, content.campaign.awakening.chance * mult));
}

/** 병종의 자연 열. 경기병(측면)은 전열로 본다(작업 지시서 T29). */
export function troopRow(unit: Pick<UnitState, "troop">, content: Content): Row {
  const natural = content.troops.find((t) => t.id === unit.troop)?.natural;
  return natural === "M" || natural === "B" ? natural : "F";
}

/**
 * 전투 뒤 각성 판정. candidates는 전투 전 상태의 부대다(그 전투에서 연대 minCohesion 이상이었는가).
 * 각성 장군은 그 부대 능력 + abilityBonus(상한 abilityCap), 자연 열은 병종의 자연 열, 나이는 age 구간.
 * mult는 확률에 곱한다(시련 던전, T147).
 * 그 부대에 장군이 없고 슬롯이 남으면 곧바로 배속한다(연대 하락·적응 없음). 아니면 명부에서 대기한다.
 */
export function rollAwakenings(
  state: GameState,
  candidates: readonly UnitState[],
  content: Content,
  rng: Rng,
  mult = 1,
): GeneralState[] {
  const aw = content.campaign.awakening;
  const born: GeneralState[] = [];
  const book = createNameBook();
  for (const g of state.player.generals) book.used.add(g.name);
  let serial = state.player.generals.length + 1;
  for (const before of candidates) {
    if (before.cohesion < aw.minCohesion) continue;
    if (!awakeningRoll(rng, content, mult)) continue;
    const unit = state.player.units.find((u) => u.id === before.id);
    if (unit === undefined) continue;
    let id = `p-g${serial}`;
    while (state.player.generals.some((g) => g.id === id)) id = `p-g${++serial}`;
    serial += 1;
    const general: GeneralState = {
      ...generalFromAbility(
        {
          id,
          name: demonName(content, book, rng),
          ability: Math.min(aw.abilityCap, unitAbility(before, content) + aw.abilityBonus),
          naturalRow: troopRow(unit, content),
        },
        content,
      ),
      age: rng.int(aw.age[0], aw.age[1]),
      origin: "awakened",
    };
    state.player.generals.push(general);
    const led = state.player.units.filter((u) => u.generalId !== undefined).length;
    if (unit.generalId === undefined && led < generalSlots(state, content)) {
      unit.generalId = general.id;
    }
    born.push(general);
  }
  return born;
}

/**
 * 태업(T143, 기획서 6장·17.1절): 충성이 slackBelow 아래인 장군. 부대에 붙어 있어도 전투에서 부대를 돕지 않는다.
 * 충성이 있는 장군 모두에게 같다. 충성이 없는 장군(가신·각성·가문)은 태업하지 않는다.
 */
export function isSlacking(general: GeneralState, content: Content): boolean {
  return (
    general.loyalty !== undefined && general.loyalty < content.campaign.market.loyalty.slackBelow
  );
}

/** 부대를 맡을 수 있는가. 볼모로 온 왕자는 충성이 hostageLeadAbove를 넘어야 한다(기획서 17.1절). */
export function canLead(general: GeneralState, content: Content): boolean {
  if (general.retired) return false;
  return (
    general.hostage !== true || (general.loyalty ?? 0) > content.campaign.prince.hostageLeadAbove
  );
}

/** 파산한 계절: 충성이 있는 장군 모두의 충성이 깎인다(기획서 20장). state를 직접 바꾼다. */
export function loyaltyFromBankruptcy(state: GameState, content: Content): void {
  for (const g of activeGenerals(state.player.generals)) {
    if (g.loyalty === undefined) continue;
    g.loyalty = Math.max(0, g.loyalty + content.campaign.market.loyalty.bankruptPerSeason);
  }
}

/** 충성을 올린다(상한 loyalty.max). 충성이 없는 장군(가신·각성·가문)은 그대로다. */
export function raiseLoyalty(general: GeneralState, amount: number, content: Content): void {
  if (general.loyalty === undefined) return;
  general.loyalty = Math.min(content.campaign.market.loyalty.max, general.loyalty + amount);
}

/** 이긴 전투에서 출전 부대를 이끈 장군의 충성 +loyalty.win. state를 직접 바꾼다. */
export function loyaltyFromWin(state: GameState, sortie: Iterable<string>, content: Content): void {
  const ids = new Set(sortie);
  for (const u of state.player.units) {
    if (!ids.has(u.id) || u.generalId === undefined) continue;
    const g = state.player.generals.find((x) => x.id === u.generalId);
    if (g !== undefined) raiseLoyalty(g, content.campaign.market.loyalty.win, content);
  }
}
