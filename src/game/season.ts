import { ageAbroad, proposeAlliance } from "./alliance";
import { syncChronicle } from "./chronicle";
import type { Content } from "@content/schema";
import type { StatId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { springCoalition, startInvasion } from "./coalition";
import { springHeroes, turnHeroes } from "./heroes";
import { arriveScouts, decayReport, sendScout, type ScoutMode } from "./intel";
import { kingdomContext, seasonTick } from "./kingdomAi";
import { expeditionMembers, openExpeditions } from "./expeditionRoster";
import { completeConstruction, drillLimit, startConstruction } from "./facilities";
import {
  activeGenerals,
  ageAllGenerals,
  loyaltyFromBankruptcy,
  raiseLoyalty,
  tickAdaptation,
} from "./generals";
import { settlePrinces } from "./princes";
import { applyLevel, settleLevels } from "./levels";
import { judgeCouncil, openCouncilYear } from "./council";
import { addNews, generateNews } from "./news";
import { borderBattles, kingdomMarket } from "./world";
import { runDelegation, staffReport } from "./staff";
import { historyStories } from "./story";
import { delegationMult } from "./staffCore";
import { assignPortraits } from "./portraits";
import { yearlyRoyals } from "./royals";
import { settleCourtship, startCourtship } from "./courtship";
import { familyAuras, familyUpkeep, homeIncome, settleFamily } from "./family";
import { marry } from "./marriage";
import { ageFamily } from "./birth";
import { takeCoupleTime } from "./coupleTime";
import { yearlyEducation } from "./education";
import { isRuined, territoryIncome } from "./territory";
import { mercenaryUpkeep, rollMarket, settleMercenaries, yearlyKingdomExiles } from "./market";
import { markCalmSeason, settleThreat } from "./threat";
import { garrisonedUnits, garrisonOf, refillFormation, rollRemnants, settleUnrest } from "./vassal";
import { turnVanguard } from "./vanguard";
import { homeBattleError } from "./homeBattle";
import { fail, ok, type Result } from "./result";
import type {
  Clock,
  ConstructionKind,
  DrillPolicy,
  GameState,
  LedgerEntry,
  LedgerKind,
  Season,
  UnitState,
} from "./types";
import { shiftedCohesion, springTraditions } from "./traditions";
import { completeForge } from "./workshop";

/**
 * 계절 턴 엔진(2단계 T15). 기획서 4장, 4.1, 8.1, 20.1절.
 * 모든 함수는 입력 상태를 바꾸지 않고 새 상태를 돌려준다.
 */

/** 연대 눈금의 끝. 구조 상수다. */
const COHESION_MAX = 100;

/** 큰 결정. 원정 선포는 expedition.ts의 declareExpedition이 따로 받는다. build는 3단계 T30. */
export type Decision =
  | { kind: "pass" }
  | { kind: "scout"; kingdomId: string; mode: ScoutMode }
  | { kind: "build"; facility: ConstructionKind }
  | { kind: "courtship"; kingdomId: string; royalId: string }
  | { kind: "marriage"; memberId: string }
  /** 외교 혼인(T148): 결정하는 순간 응하거나 거절한다. */
  | { kind: "alliance"; kingdomId: string; generalId: string; royalId: string }
  /** 부부의 시간(2026-12-07 개정): 결정하는 순간 출생 판정. */
  | { kind: "coupleTime"; memberId: string };

/** 방침마다 오르는 능력(기획서 8.1절 표). */
const DRILL_STATS: Record<DrillPolicy, readonly StatId[]> = {
  front: ["hp", "def", "thr"],
  middle: ["mind", "sup"],
  back: ["atk", "crit"],
  formation: [],
  joint: [],
};

function clone(state: GameState): GameState {
  return structuredClone(state);
}

export function applyDecision(
  state: GameState,
  decision: Decision,
  content: Content,
): Result<GameState> {
  if (state.decisionsLeft <= 0) {
    return fail("noDecisionsLeft");
  }
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return fail(waiting);
  const next = clone(state);
  switch (decision.kind) {
    case "pass":
      break;
    case "scout": {
      const rng = createRng(next.rngState);
      const error = sendScout(next, decision.kingdomId, decision.mode, content, rng);
      if (error !== undefined) {
        return fail(error);
      }
      next.rngState = rng.getState();
      break;
    }
    case "build": {
      const error = startConstruction(next, decision.facility, content);
      if (error !== undefined) {
        return fail(error);
      }
      break;
    }
    case "courtship": {
      const error = startCourtship(next, decision.kingdomId, decision.royalId, content);
      if (error !== undefined) return fail(error);
      break;
    }
    case "marriage": {
      const error = marry(next, decision.memberId, content);
      if (error !== undefined) return fail(error);
      break;
    }
    case "alliance": {
      const { kingdomId, generalId, royalId } = decision;
      const error = proposeAlliance(next, kingdomId, generalId, royalId, content);
      if (error !== undefined) return fail(error);
      break;
    }
    case "coupleTime": {
      const error = takeCoupleTime(next, decision.memberId, content);
      if (error !== undefined) return fail(error);
      break;
    }
  }
  next.decisionsLeft -= 1;
  return ok(next);
}

/** 훈련 방침을 주거나 거둔다. 방침을 받는 부대 수는 훈련 시설 수 × unitsPerFacility까지다. */
export function setDrill(
  state: GameState,
  unitId: string,
  policy: DrillPolicy | null,
  content: Content,
): Result<GameState> {
  const unit = state.player.units.find((u) => u.id === unitId);
  if (unit === undefined) {
    return fail("unknownUnit");
  }
  // 주둔 부대는 훈련 방침을 받지 않는다(기획서 18.1절 「주둔」, T33).
  if (policy !== null && garrisonOf(state, unitId) !== undefined) return fail("garrisoned");
  if (policy !== null && unit.drill === null) {
    const used = state.player.units.filter((u) => u.drill !== null).length;
    if (used >= drillLimit(state, content)) {
      return fail("drillLimit");
    }
  }
  const next = clone(state);
  next.player.units.find((u) => u.id === unitId)!.drill = policy;
  return ok(next);
}

/** 한 주 상승량에 상한 규칙을 건다: 상한 nearCapRange 이내면 nearCapMult배, 상한은 넘지 않는다. */
function raiseStat(value: number, gain: number, cap: number, content: Content): number {
  const g = content.campaign.growth;
  if (value >= cap) {
    return value;
  }
  const step = value >= cap - g.nearCapRange ? gain * g.nearCapMult : gain;
  return Math.min(cap, value + step);
}

function raiseCohesion(unit: UnitState, gain: number) {
  // 용병(T54)은 훈련으로 연대가 오르지 않는다.
  if (unit.mercenary !== undefined) return;
  unit.cohesion = Math.min(COHESION_MAX, unit.cohesion + gain);
}

/**
 * 한 부대를 weeks주 훈련한다(기획서 8.1절).
 * - 대형 훈련의 적성 진척은 2단계에서 쓰지 않는다(데이터 명세 8.4: aptitudeBonus는 비워 둔다).
 * - 합동 훈련을 받을 부대인지는 부르는 쪽이 `jointActive`로 가린다(Q-010 C).
 */
export function trainUnit(unit: UnitState, weeks: number, content: Content, mult = 1) {
  const policy = unit.drill;
  if (policy === null || weeks <= 0) {
    return;
  }
  const g = content.campaign.growth;
  const cap = unit.foundStat + g.capOverFound;
  const mains = content.troops.find((t) => t.id === unit.troop)!.mainStats;
  for (let w = 0; w < weeks; w += 1) {
    if (policy === "joint") {
      raiseCohesion(unit, g.jointCohPerWeek * mult);
      for (const s of mains)
        unit.stats[s] = raiseStat(unit.stats[s], g.jointStatPerWeek * mult, cap, content);
    } else if (policy === "formation") {
      raiseCohesion(unit, g.formationCohPerWeek * mult);
    } else {
      raiseCohesion(unit, g.drillCohPerWeek * mult);
      for (const s of DRILL_STATS[policy]) {
        unit.stats[s] = raiseStat(unit.stats[s], g.drillStatPerWeek * mult, cap, content);
      }
    }
  }
}

function addLedger(
  state: GameState,
  when: Clock,
  kind: LedgerKind,
  amount: number,
): LedgerEntry | undefined {
  if (amount === 0) {
    return undefined;
  }
  const entry = { when: { ...when }, kind, amount };
  state.log.push(entry);
  state.tribute += amount;
  return entry;
}

/** 계절 정산(기획서 20.1절). 원정 유지비는 원정 중 주마다 이미 뺐다. */
function settleTribute(state: GameState, content: Content) {
  const e = content.campaign.economy;
  const p = state.player;
  const when = state.clock;
  addLedger(state, when, "income.home", homeIncome(state, content));
  // 영지 수입(3단계 T32): 멸망 100%, 속국은 세율만큼. 영지가 여럿이면 한 줄로 모은다.
  addLedger(
    state,
    when,
    "income.territory",
    territoryIncome(state, content).reduce((a, [, v]) => a + v, 0),
  );
  addLedger(state, when, "upkeep.units", -e.unitUpkeep * p.units.length);
  // 용병 계약금(5단계 T54).
  addLedger(state, when, "upkeep.mercenary", -mercenaryUpkeep(state));
  addLedger(state, when, "upkeep.salary", -e.salary * activeGenerals(p.generals).length);
  addLedger(state, when, "upkeep.facilities", -e.facilityUpkeep * p.facilities.training);
  // 가문 유지비(4단계 T45): 배우자·후보, 아이, 가정교사 운영.
  addLedger(state, when, "upkeep.family", -familyUpkeep(state, content));
}

function seasonIndex(c: Clock): number {
  return c.year * 4 + c.season;
}

export function nextClock(c: Clock): Clock {
  return c.season === 3
    ? { year: c.year + 1, season: 0, week: 0 }
    : { year: c.year, season: (c.season + 1) as Season, week: 0 };
}

/**
 * 이번 계절 합동 훈련이 듣는 부대(Q-010 C, 5단계 T51). 기획서 8.1절 「같은 레인을 예정한 토큰들」:
 * 출전 편성에서 같은 레인(칸 번호)에 선 합동 훈련 부대가 둘 이상이면 그 부대들이 함께 큰다.
 * 혼자이거나 편성 밖(예비대·미배치·주둔)이면 자라지 않는다. 방침 수 제한은 그대로다.
 */
export function jointActive(state: GameState): Set<string> {
  const drills = new Map(state.player.units.map((u) => [u.id, u.drill]));
  const garrisoned = garrisonedUnits(state);
  const byLane = new Map<string, string[]>();
  for (const [cell, id] of Object.entries(state.player.formation.cells)) {
    if (id === undefined || drills.get(id) !== "joint" || garrisoned.has(id)) continue;
    const lane = cell.slice(1);
    byLane.set(lane, [...(byLane.get(lane) ?? []), id]);
  }
  return new Set([...byLane.values()].filter((ids) => ids.length >= 2).flat());
}

/** 계절 끝. 순서는 작업 지시서 T15에 고정되어 있다. */
export function endSeason(state: GameState, content: Content): GameState {
  const next = clone(state);
  const weeks = content.campaign.season.weeks;

  // 1. 남은 주의 정찰 결과 도착. 12주를 넘는 것은 다음 계절 0주에 온다(아래 7번 뒤).
  {
    const rng = createRng(next.rngState);
    arriveScouts(next, weeks - 1, content, rng);
    next.rngState = rng.getState();
  }

  // 2. 훈련. 원정에 나간 주는 빼고.
  // 주둔 부대는 훈련하지 않는다(T33).
  // 훈련 오라(T41)는 상승량에 곱한다.
  // 합동 훈련은 같은 레인의 짝이 있을 때만 든다(Q-010 C).
  const garrisoned = garrisonedUnits(next);
  const joint = jointActive(next);
  // 위임한 교관의 효율(5단계 T57)도 상승량에 곱한다. 위임을 끄면 1이다.
  const trainMult =
    (1 + familyAuras(next, content).training) * delegationMult(next, "drill", content);
  for (const unit of next.player.units) {
    if (garrisoned.has(unit.id)) continue;
    if (unit.drill === "joint" && !joint.has(unit.id)) continue;
    const trained = weeks - (next.awayWeeks[unit.id] ?? 0);
    trainUnit(unit, trained, content, trainMult);
    // 통솔 훈련(T54, TODO(Q-033)): 합동 훈련을 받은 부대의 장군 충성 +leadDrill.
    if (unit.drill === "joint" && trained > 0 && unit.generalId !== undefined) {
      const g = next.player.generals.find((x) => x.id === unit.generalId);
      if (g !== undefined) raiseLoyalty(g, content.campaign.market.loyalty.leadDrill, content);
    }
  }
  // 2-1. 장군 적응(3단계 T29). 원정 중에 흐른 주는 passWeek가 이미 셌다. 남은 주를 센다.
  {
    const away = new Set(openExpeditions(next).flatMap(expeditionMembers));
    tickAdaptation(next, weeks - next.clock.week, away, content);
  }

  // 3. 공물 정산. 파산이면 모든 부대 연대가 떨어진다.
  settleTribute(next, content);
  if (next.tribute < 0) {
    for (const unit of next.player.units) {
      unit.cohesion = shiftedCohesion(unit, content.campaign.economy.bankruptCohPerSeason, content);
    }
    loyaltyFromBankruptcy(next, content);
  }
  // 3-0. 용병 계약(T54): 파산이면 모두 이탈, 아니면 남은 계절이 줄고 끝난 계약은 돌아간다.
  {
    const arrives = nextClock(next.clock);
    addNews(next, settleMercenaries(next, content, arrives), arrives);
  }

  // 3-1. 경험 보조금, 레벨과 등급(3단계 T28). 공물 정산 다음.
  settleLevels(next, content);

  // 3-2. 가문 생활(4단계 T41): 축제·선물·공동 행사 비용, 친밀, 방치. 구애 앞이라 이번 계절에 든 공주는 다음 계절부터 받는다.
  // 공동 행사의 정치 효과를 받는 나라는 불만(4-1)과 낡음(6)에 넘긴다(세이브에 넣지 않는다).
  let eventKingdoms: string[];
  {
    const arrives = nextClock(next.clock);
    const settled = settleFamily(next, content, arrives);
    eventKingdoms = settled.eventKingdoms;
    addNews(next, settled.news, arrives);
  }

  // 3-2-1. 왕자의 충성(T143): 볼모의 마음, 출신 속국의 불만, 망명.
  {
    const arrives = nextClock(next.clock);
    addNews(next, settlePrinces(next, content, arrives), arrives);
  }

  // 3-3. 구애 예물과 진척(4단계 T39). 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
  {
    const arrives = nextClock(next.clock);
    const rng = createRng(next.rngState).fork(`courtship:${next.clock.year}.${next.clock.season}`);
    addNews(next, settleCourtship(next, content, rng, arrives), arrives);
  }

  // 3-4. 왕국 시장(5단계 T56): 플레이어가 사지 않은 매물을 왕국이 사고, 왕국이 판 부대는 다음 계절 매물이 된다.
  // 편성 다시 짜기(4번) 앞이라 사고판 부대가 이번 편성에 바로 반영된다. 게임 rng는 그대로다.
  {
    const arrives = nextClock(next.clock);
    const c = next.clock;
    const rng = createRng(next.rngState).fork(`kingdomMarket:${c.year}.${c.season}`);
    addNews(next, kingdomMarket(next, content, rng, arrives), arrives);
  }

  // 4. 왕국 AI 계절 처리(T16). 왕국마다 게임 rng에서 갈라낸 rng를 쓰고, 게임 rng는 한 걸음 나아간다.
  const rng = createRng(next.rngState);
  for (const id of Object.keys(next.kingdoms).sort()) {
    // 멸망한 왕국은 AI 처리에서 빠진다(T32). 갈라낸 rng 이름이 왕국 id라 다른 왕국은 영향이 없다.
    if (isRuined(next, id)) continue;
    const ctx = kingdomContext(next, id, content);
    next.kingdoms[id] = seasonTick(next.kingdoms[id]!, ctx, content, rng.fork(`kingdom:${id}`));
  }
  rng.next();
  next.rngState = rng.getState();

  // 4-1. 속국 불만·반란 판정(3단계 T33). 왕국 AI 다음, 소식 앞. 게임 rng는 그대로다.
  {
    const rebels = settleUnrest(next, content, eventKingdoms);
    markCalmSeason(next, content);
    // 주둔이 없어 전투 없이 독립한 속국은 다음 계절 소식으로 알린다(확인된 사실).
    const arrives = nextClock(next.clock);
    const waiting = new Set(next.rebellions.map((r) => r.kingdomId));
    addNews(
      next,
      rebels
        .filter((id) => next.territories[id] === undefined && !waiting.has(id))
        .map((id) => ({
          id: `news-${arrives.year}-${arrives.season}-independence-${id}`,
          when: { ...arrives },
          kind: "war" as const,
          textKey: "news.war.independence",
          params: { kingdom: id },
          confirmed: true,
          wrong: false,
        })),
      arrives,
    );
  }

  // 4-2. 평의회 판정(5단계 T58): 연간 과제의 한 해 유지, 겨울이면 연간 과제. 보상 경험은 레벨에 바로 반영한다.
  judgeCouncil(state, next, content);
  applyLevel(next, content);

  // 5. 소식. 다음 계절 시작에 들어온다.
  {
    const rng = createRng(next.rngState);
    const arrives = nextClock(next.clock);
    addNews(next, generateNews(next, content, rng, arrives), arrives);
    next.rngState = rng.getState();
  }

  // 6. 리포트 등급 낡음.
  for (const id of Object.keys(next.intel)) {
    // 멸망 영지는 내부 등급 4로 고정이다(기획서 18.1절 6번).
    if (isRuined(next, id)) continue;
    // 공동 행사(2026-12-07 개정): 출신 독립국의 리포트는 그 계절 낡지 않는다.
    if (eventKingdoms.includes(id) && next.territories[id] === undefined) continue;
    decayReport(next, id, content.campaign.intel.seasonDecay, content);
  }

  // 7. 시계와 결정 수. 원정 하나가 계절을 넘기면 다음 계절 결정이 하나 적다(기획서 4.1절).
  // 원정이 둘이면 둘 다 센다(5단계 T52).
  // 끝난 원정은 그 계절 동안만 결과를 보여 주고, 계절이 끝나면 지운다.
  next.expeditions = openExpeditions(next);
  // 나가 있는 원정이 없으면 출전 편성의 빈 칸을 채운다. 공성에서 돌아온 편성이 11칸이 안 된 채
  // 저장된 세이브(이 수정 전)도 여기서 낫는다.
  if (next.expeditions.length === 0) refillFormation(next, content);
  const crossing = next.expeditions.length;
  for (const e of next.expeditions) e.crossedSeason = true;
  next.clock = nextClock(next.clock);
  // 부부의 시간은 그 계절의 일이다(같은 배우자에게 한 계절 한 번).
  delete next.coupleTime;
  // 해마다 봄 계절 턴 시작: 모든 장군 노화와 은퇴(3단계 T29). 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
  if (next.clock.season === 0) {
    ageAbroad(next);
    ageAllGenerals(next, content, createRng(next.rngState).fork(`aging:${next.clock.year}`));
    // 왕국의 빈 장군 자리를 망명 장군으로(5단계 T54, 기획서 10.2절 3번).
    addNews(
      next,
      yearlyKingdomExiles(next, content, createRng(next.rngState).fork(`exile:${next.clock.year}`)),
      next.clock,
    );
    // 왕국끼리의 국경 전투(5단계 T56, 기획서 10.2절 「전쟁 판단」).
    addNews(
      next,
      borderBattles(next, content, createRng(next.rngState).fork(`border:${next.clock.year}`)),
      next.clock,
    );
    // 위협도는 해마다 봄에 줄고, 가진 땅의 바닥까지는 다시 오른다(T112, 기획서 21.1절).
    settleThreat(next, content);
    // 연합군(T114): 정산한 위협도로 결성하거나, 있던 연합이 깨지거나 다시 선전포고한다.
    springCoalition(next, content);
    // 용사 원정(T117): 연합군이 있는 해에는 오지 않는다.
    springHeroes(next, content);
    // 잔당(T33): 멸망 영지마다 해마다 한 번.
    rollRemnants(next, content);
    // 왕족 명부(4단계 T38): 나이, 떠남, 성년, 출생. 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
    addNews(
      next,
      yearlyRoyals(next, content, createRng(next.rngState).fork(`royals:${next.clock.year}`)),
      next.clock,
    );
    // 성년이 된 공주의 초상(해시라 rng를 쓰지 않는다).
    assignPortraits(next, content);
    // 교육·적성·성년 의식(4단계 T44). 출생 앞이라 성년이 된 아이가 아이 정원에서 먼저 빠진다.
    addNews(
      next,
      yearlyEducation(next, content, createRng(next.rngState).fork(`education:${next.clock.year}`)),
      next.clock,
    );
    // 가문 나이(4단계 T43). 출생은 해마다 판정하지 않고 부부의 시간에서 한다(2026-12-07 개정).
    ageFamily(next);
  }
  // 가을이 끝나면 연합군이 온다(T114). 겨울 첫머리에 방어전을 기다린다.
  if (next.clock.season === 3) startInvasion(next, content);
  // 용사 원정(T117): 여름 첫머리에 소식이 들리고, 여름이 끝나면 본거지에 온다.
  turnHeroes(next, content);
  // 시설 완공(3단계 T30): 새 계절 0주에 올라간다.
  completeConstruction(next, content);
  // 벼리던 장비(T128)도 새 계절 0주에 오른다.
  completeForge(next);
  // 평의회(T58): 봄이면 연간 과제 셋.
  openCouncilYear(next, content);
  // 이적 시장 매물(5단계 T53): 새 계절의 등급으로 다시 뽑는다.
  rollMarket(next, content);
  next.decisionsLeft = Math.max(0, content.campaign.season.decisions - crossing);
  next.awayWeeks = {};

  // 지난 계절 안에 오지 못한 정찰은 이번 계절 0주에 도착하고, 즉시 계절 낡음을 한 번 받는다.
  if (next.pendingScouts.length > 0) {
    const late = next.pendingScouts.map((p) => p.kingdomId);
    for (const p of next.pendingScouts) p.arriveWeek = 0;
    const rng = createRng(next.rngState);
    arriveScouts(next, 0, content, rng);
    next.rngState = rng.getState();
    for (const id of late) decayReport(next, id, content.campaign.intel.seasonDecay, content);
  }

  // 참모(5단계 T57): 지난 계절의 예외 보고를 모으고, 위임한 일을 새 계절 첫머리에 실행한다.
  next.staff.report = staffReport(state, next, content);
  runDelegation(next, content);

  // 은퇴한 지휘관과 떠난 용병을 연대기의 재임에 맞춘다(T70).
  syncChronicle(next);
  // 해마다 봄의 부대 전통(T124). 막 닫힌 재임에서 은퇴를 읽는다.
  if (next.clock.season === 0) springTraditions(next, content);
  // 이웃 왕국의 선발대(T75): 첫해 여름에 나타나고 계절이 끝나면 물러간다. rng를 쓰지 않는다.
  turnVanguard(next, content);
  // 막 맞춘 이력에서 나오는 사건(T71). 이야기만 있고 rng를 쓰지 않는다.
  addNews(next, historyStories(next, content), next.clock);

  // 공물 내역은 최근 4계절분만 둔다(데이터 명세 8.4).
  const now = seasonIndex(next.clock);
  next.log = next.log.filter((entry) => now - seasonIndex(entry.when) <= 4);
  return next;
}

export function isBankrupt(state: GameState): boolean {
  return state.tribute < 0;
}
